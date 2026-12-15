/**
 * Webhook payload test: compares the webhook payload that FormSG sends with
 * the committed reference files. See the README beside this file.
 */
import dbHandler from '__tests__/unit/backend/helpers/jest-db'
import formsg from '@opengovsg/formsg-sdk'
import { ObjectId } from 'bson'
import {
  BasicField,
  FormFieldDto,
  FormStatus,
  FormWebhookFormat,
  WorkflowType,
} from 'formsg-shared/types'

import {
  buildFormFields,
  buildFormInputs,
  COVERED_FIELD_TYPES,
  FIELD_TYPES_NOT_COVERED,
  FORM_ID,
  NEXT_STEP_EMAIL,
  WORKFLOW_STEP_IDS,
} from './helpers/form'
import { Login, logIn, loginFormOptions } from './helpers/login'
import {
  expectToMatchReferenceFile,
  toReferenceContent,
} from './helpers/reference-file'
import {
  createTestApp,
  stubExternalServices,
  submitMrfFormAndCaptureWebhook,
  submitStorageFormAndCaptureWebhook,
} from './helpers/submission'

jest.mock('axios')
jest.mock('src/app/modules/webhook/webhook.validation')
// The frontend code that builds the submission reads the SDK mode from here.
jest.mock('~/env', () => ({ env: { formsgSdkMode: 'test' } }))

const PLUMBER_WEBHOOK_URL = 'https://plumber.gov.sg/webhooks/reference'
const OTHER_WEBHOOK_URL = 'https://webhook-consumer.example/webhook'

const app = createTestApp()
// The SDK as a webhook consumer uses it.
const sdk = formsg({ mode: 'test' })

describe('webhook payload', () => {
  beforeAll(async () => await dbHandler.connect())
  beforeEach(() => stubExternalServices())
  afterEach(async () => {
    await dbHandler.clearDatabase()
    jest.restoreAllMocks()
    jest.clearAllMocks()
  })
  afterAll(async () => await dbHandler.closeDatabase())

  it('covers every field type', () => {
    expect([...COVERED_FIELD_TYPES, ...FIELD_TYPES_NOT_COVERED].sort()).toEqual(
      Object.values(BasicField).sort(),
    )
  })

  /**
   * Submits the first step of an MRF form, then returns the content to
   * compare with a reference file.
   */
  const sendMrfFirstStep = async ({
    login,
    webhook,
    workflowStepCount,
    decrypt,
  }: {
    login: Login
    webhook: { url: string; webhookFormat?: FormWebhookFormat }
    workflowStepCount: 1 | 2
    decrypt: (formSecretKey: string, data: never) => unknown
  }) => {
    const formKeys = sdk.crypto.generate()
    const fields = buildFormFields(COVERED_FIELD_TYPES)
    const workflow = [
      {
        _id: WORKFLOW_STEP_IDS[0],
        workflow_type: WorkflowType.Static,
        emails: [],
        edit: fields.map((field) => field._id),
      },
      {
        _id: WORKFLOW_STEP_IDS[1],
        workflow_type: WorkflowType.Static,
        emails: [NEXT_STEP_EMAIL],
        edit: [],
      },
    ]
    const { form } = await dbHandler.insertMultirespondentForm({
      formId: new ObjectId(FORM_ID) as never,
      formOptions: {
        status: FormStatus.Public,
        hasCaptcha: false,
        ...loginFormOptions(login),
        publicKey: formKeys.publicKey,
        form_fields: fields,
        workflow: workflow.slice(0, workflowStepCount),
        webhook: { ...webhook, isRetryEnabled: false },
      } as never,
    })

    const webhookBody = await submitMrfFormAndCaptureWebhook({
      app,
      formId: FORM_ID,
      // The browser receives the form fields as JSON.
      formFields: JSON.parse(
        JSON.stringify(form.form_fields),
      ) as FormFieldDto[],
      formInputs: buildFormInputs(COVERED_FIELD_TYPES),
      cookies: await logIn(login, FORM_ID),
    })
    const decryptedContent = decrypt(
      formKeys.secretKey,
      webhookBody.data as never,
    )
    return toReferenceContent({ webhookBody, decryptedContent })
  }

  // An MRF form does not support Singpass login without Myinfo.
  const MRF_LOGINS: Login[] = ['no-login', 'myinfo', 'corppass']

  describe('MRF form, V4 format', () => {
    describe.each(MRF_LOGINS)('%s', (login) => {
      it.each([
        ['a Plumber webhook URL', { url: PLUMBER_WEBHOOK_URL }],
        [
          'any other webhook URL',
          { url: OTHER_WEBHOOK_URL, webhookFormat: 'v4' as const },
        ],
      ])('sends the reference payload to %s', async (_, webhook) => {
        const content = await sendMrfFirstStep({
          login,
          webhook,
          workflowStepCount: 2,
          decrypt: sdk.cryptoV4.decrypt,
        })

        await expectToMatchReferenceFile(`mrf-v4.${login}.json`, content)
      })
    })
  })

  describe('MRF form, V1 format', () => {
    it.each(MRF_LOGINS)('sends the reference payload (%s)', async (login) => {
      const content = await sendMrfFirstStep({
        login,
        webhook: { url: OTHER_WEBHOOK_URL, webhookFormat: 'v1' },
        // The backend sends V1 only when the workflow has one step.
        workflowStepCount: 1,
        decrypt: sdk.crypto.decrypt,
      })

      await expectToMatchReferenceFile(`mrf-v1.${login}.json`, content)
    })
  })

  describe('storage mode form, V1 format', () => {
    it.each<Login>(['no-login', 'singpass', 'corppass', 'myinfo'])(
      'sends the reference payload (%s)',
      async (login) => {
        const formKeys = sdk.crypto.generate()
        const { form } = await dbHandler.insertEncryptForm({
          formId: new ObjectId(FORM_ID) as never,
          formOptions: {
            status: FormStatus.Public,
            hasCaptcha: false,
            ...loginFormOptions(login),
            publicKey: formKeys.publicKey,
            form_fields: buildFormFields(COVERED_FIELD_TYPES),
            webhook: { url: OTHER_WEBHOOK_URL, isRetryEnabled: false },
          } as never,
        })

        const webhookBody = await submitStorageFormAndCaptureWebhook({
          app,
          formId: FORM_ID,
          // The browser receives the form fields as JSON.
          formFields: JSON.parse(
            JSON.stringify(form.form_fields),
          ) as FormFieldDto[],
          formInputs: buildFormInputs(COVERED_FIELD_TYPES),
          cookies: await logIn(login, FORM_ID),
        })
        const decryptedContent = sdk.crypto.decrypt(
          formKeys.secretKey,
          webhookBody.data as never,
        )
        const content = toReferenceContent({ webhookBody, decryptedContent })

        await expectToMatchReferenceFile(`storage-v1.${login}.json`, content)
      },
    )
  })
})
