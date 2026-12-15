import fs from 'fs'
import path from 'path'
import prettier from 'prettier'

const REFERENCE_FILES_DIR = path.join(__dirname, '..', 'reference-files')
const UPDATE_ENV_VAR = 'UPDATE_WEBHOOK_REFERENCE_FILES'

type Json = Record<string, unknown>

/**
 * What a reference file holds.
 *
 * - `webhookBody`: the JSON body that FormSG posts to the webhook URL.
 * - `decryptedContent`: what the FormSG SDK returns when the webhook consumer
 *   decrypts `webhookBody.data` with the form secret key.
 */
export interface ReferenceContent {
  webhookBody: { data: Json }
  decryptedContent: Json
}

const replaceString = (object: Json, key: string, placeholder: string) => {
  if (!(key in object)) return
  // A placeholder must not hide a change of type.
  expect(typeof object[key]).toBe('string')
  expect(object[key]).not.toBe('')
  object[key] = placeholder
}

/**
 * Replaces each value that differs between test runs with a placeholder.
 */
export const toReferenceContent = ({
  webhookBody,
  decryptedContent,
}: {
  webhookBody: unknown
  decryptedContent: unknown
}): ReferenceContent => {
  // The JSON round trip yields what the webhook consumer receives.
  const content: ReferenceContent = JSON.parse(
    JSON.stringify({ webhookBody, decryptedContent }),
  )
  const { data } = content.webhookBody

  replaceString(data, 'submissionId', '<submission ID>')
  replaceString(data, 'created', '<ISO 8601 timestamp>')
  replaceString(data, 'encryptedContent', '<encrypted content>')
  replaceString(
    data,
    'encryptedSubmissionSecretKey',
    '<encrypted submission secret key>',
  )
  replaceString(data, 'verifiedContent', '<encrypted verified content>')

  const attachmentDownloadUrls = (data.attachmentDownloadUrls ?? {}) as Json
  for (const fieldId of Object.keys(attachmentDownloadUrls)) {
    replaceString(attachmentDownloadUrls, fieldId, '<signed S3 URL>')
  }

  const workflowContent = (data.workflowContent ?? {}) as {
    submittedSteps?: Json[]
  }
  for (const step of workflowContent.submittedSteps ?? []) {
    replaceString(step, 'submittedAt', '<ISO 8601 timestamp>')
  }

  replaceString(
    content.decryptedContent,
    'submissionSecretKey',
    '<submission secret key>',
  )
  const responses = content.decryptedContent.responses
  if (responses && !Array.isArray(responses)) {
    for (const response of Object.values(responses as Record<string, Json>)) {
      if (response.fieldType === 'table') {
        response.answer = withRowIdPlaceholders(response.answer as TableAnswer)
      }
    }
  }

  return content
}

type TableAnswer = Record<string, { rowNum: number }>

/** The respondent's browser generates a random ID for each table row. */
const withRowIdPlaceholders = (answer: TableAnswer): TableAnswer =>
  Object.fromEntries(
    Object.values(answer)
      .sort((a, b) => a.rowNum - b.rowNum)
      .map((row) => [`<row ID ${row.rowNum + 1}>`, row]),
  )

/**
 * Compares the content with the committed reference file.
 *
 * The update command is the only way to change a reference file, so that
 * `jest -u` cannot change one by accident.
 */
export const expectToMatchReferenceFile = async (
  fileName: string,
  content: ReferenceContent,
): Promise<void> => {
  const filePath = path.join(REFERENCE_FILES_DIR, fileName)

  if (process.env[UPDATE_ENV_VAR] === 'true') {
    if (process.env.CI) {
      throw new Error(`${UPDATE_ENV_VAR} must not be set in CI`)
    }
    fs.mkdirSync(REFERENCE_FILES_DIR, { recursive: true })
    // The pre-commit hook formats JSON files with Prettier.
    fs.writeFileSync(
      filePath,
      await prettier.format(JSON.stringify(content), { filepath: filePath }),
    )
    return
  }

  const reference = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  try {
    expect(content).toEqual(reference)
  } catch (error) {
    if (error instanceof Error) {
      error.message = [
        `The webhook payload differs from reference-files/${fileName}.`,
        'Webhook consumers parse this payload, so a change can break them.',
        'If the change is intended, follow the README beside this test.',
        '',
        error.message,
      ].join('\n')
    }
    throw error
  }
}
