import { setupApp } from '__tests__/integration/helpers/express-setup'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { GrowthBook } from '@growthbook/growthbook'
import axios, { AxiosResponse } from 'axios'
import { Express, Router } from 'express'
import {
  MULTIRESPONDENT_FORM_SUBMISSION_VERSION,
  VIRUS_SCANNER_SUBMISSION_VERSION,
} from 'formsg-shared/constants'
import { featureFlags } from 'formsg-shared/constants/feature-flags'
import { FormFieldDto } from 'formsg-shared/types'
import mongoose from 'mongoose'
import session from 'supertest-session'

import config, { aws } from 'src/app/config/config'
import getSubmissionModel from 'src/app/models/submission.server.model'
import * as WebhookValidationModule from 'src/app/modules/webhook/webhook.validation'
import { PublicFormsRouter } from 'src/app/routes/api/v3/forms/public-forms.routes'
import { s3Operations } from 'src/app/utils/aws-s3'

import {
  ATTACHMENT_CONTENT,
  ATTACHMENT_FIELD_ID,
  ATTACHMENT_FILE_NAME,
} from './form'

import {
  createClearSubmissionWithVirusScanningFormData,
  createClearSubmissionWithVirusScanningFormDataV4,
} from '~features/public-form/utils/createSubmission'
import { FormFieldValues } from '~templates/Field'

const QUARANTINE_KEY = '1b90195b-ce8a-4590-810b-04ebaef8e4dd'
const CLEAN_KEY = '3b241101-e2bb-4255-8caf-4136c566a962'
const WAIT_TIMEOUT_MS = 10_000

/**
 * The public form routes, with the feature flags that production turns on.
 */
export const createTestApp = (): Express => {
  const router = Router()
  router.use((req, _res, next) => {
    const growthbook = new GrowthBook()
    growthbook.setFeatures({
      // Without this flag, only Plumber webhook URLs receive MRF webhooks.
      [featureFlags.enableMrfWebhooks]: { defaultValue: true },
    })
    req.growthbook = growthbook
    next()
  })
  router.use(PublicFormsRouter)
  return setupApp('/forms', router)
}

/**
 * Replaces the services outside the backend: S3, the virus scanner, the mail
 * server and the webhook consumer's server.
 *
 * IMPORTANT: The spec file must call `jest.mock` on `axios` and
 * `webhook.validation` first.
 */
export const stubExternalServices = (): void => {
  const s3Objects = new Map<string, Buffer>()
  jest.spyOn(aws.s3, 'send').mockImplementation(async (command: unknown) => {
    if (command instanceof PutObjectCommand) {
      const { Bucket, Key, Body } = command.input
      s3Objects.set(
        `${Bucket}/${Key}`,
        Buffer.from(Body as string | Uint8Array),
      )
      return {}
    }
    if (command instanceof GetObjectCommand) {
      const { Bucket, Key } = command.input
      // An object that the test did not upload is the scanned attachment.
      const body = s3Objects.get(`${Bucket}/${Key}`) ?? ATTACHMENT_CONTENT
      return {
        Body: {
          transformToString: async () => body.toString(),
          transformToByteArray: async () => new Uint8Array(body),
        },
      }
    }
    return Promise.reject(new Error('Unexpected S3 operation'))
  })
  jest
    .spyOn(s3Operations, 'getSignedUrl')
    .mockImplementation(
      async ({ Bucket, Key }) => `https://s3.example/${Bucket}/${Key}`,
    )
  jest.spyOn(aws.guarddutyLambda, 'invoke').mockResolvedValue({
    Payload: Buffer.from(
      JSON.stringify({
        statusCode: 200,
        body: JSON.stringify({
          cleanFileKey: CLEAN_KEY,
          destinationVersionId: 'version',
        }),
      }),
    ),
  } as never)

  jest.spyOn(config.mail.transporter, 'sendMail').mockResolvedValue({} as never)

  jest
    .mocked(WebhookValidationModule)
    .validateWebhookUrl.mockResolvedValue(undefined)
  jest.mocked(axios).post.mockResolvedValue({
    data: { result: 'ok' },
    status: 200,
    statusText: 'success',
    headers: {},
    config: {},
  } as AxiosResponse)
}

const waitFor = async (isDone: () => Promise<boolean> | boolean) => {
  const deadline = Date.now() + WAIT_TIMEOUT_MS
  while (!(await isDone())) {
    if (Date.now() > deadline) {
      throw new Error('The backend did not send the webhook in time')
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

interface SubmissionArgs {
  app: Express
  formId: string
  formFields: FormFieldDto[]
  formInputs: Record<string, unknown>
  cookies: string[]
}

type WebhookBody = { data: Record<string, unknown> }

const QUARANTINE_MAP = [
  { fieldId: ATTACHMENT_FIELD_ID, quarantineBucketKey: QUARANTINE_KEY },
]

/**
 * Posts the submission as the respondent's browser does, then returns the
 * body of the webhook that the backend sends.
 */
const postAndCaptureWebhook = async ({
  app,
  path,
  formData,
  cookies,
}: {
  app: Express
  path: string
  formData: FormData
  cookies: string[]
}): Promise<WebhookBody> => {
  const response = await session(app)
    .post(path)
    .query({ captchaResponse: 'null' })
    .set('Cookie', cookies)
    .field('body', formData.get('body') as string)
    .attach(ATTACHMENT_FILE_NAME, Buffer.alloc(0), ATTACHMENT_FIELD_ID)
  expect(response.body).toMatchObject({ submissionId: expect.any(String) })

  // The backend sends the webhook after it responds to the respondent, then
  // records the webhook consumer's response on the submission.
  const Submission = getSubmissionModel(mongoose)
  await waitFor(async () => {
    const submission = await Submission.findById(response.body.submissionId)
    return (submission?.webhookResponses?.length ?? 0) > 0
  })

  const posts = jest.mocked(axios).post.mock.calls
  expect(posts).toHaveLength(1)
  return posts[0][1] as WebhookBody
}

/** Submits the first step of an MRF form. */
export const submitMrfFormAndCaptureWebhook = ({
  app,
  formId,
  formFields,
  formInputs,
  cookies,
}: SubmissionArgs): Promise<WebhookBody> =>
  postAndCaptureWebhook({
    app,
    path: `/forms/${formId}/submissions/multirespondent`,
    formData: createClearSubmissionWithVirusScanningFormDataV4(
      {
        formFields,
        formInputs: formInputs as FormFieldValues,
        version: MULTIRESPONDENT_FORM_SUBMISSION_VERSION,
      },
      QUARANTINE_MAP,
    ),
    cookies,
  })

/** Submits a storage mode form. */
export const submitStorageFormAndCaptureWebhook = ({
  app,
  formId,
  formFields,
  formInputs,
  cookies,
}: SubmissionArgs): Promise<WebhookBody> =>
  postAndCaptureWebhook({
    app,
    path: `/forms/${formId}/submissions/storage`,
    formData: createClearSubmissionWithVirusScanningFormData(
      {
        formFields,
        formInputs: formInputs as FormFieldValues,
        version: VIRUS_SCANNER_SUBMISSION_VERSION,
      },
      QUARANTINE_MAP,
    ),
    cookies,
  })
