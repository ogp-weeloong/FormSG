import { ObjectId } from 'bson'
import { createHash } from 'crypto'
import { BasicField } from 'formsg-shared/types'

import { aws } from 'src/app/config/config'

import { CHECKBOX_OTHERS_INPUT_VALUE } from '~templates/Field/Checkbox/constants'
import { RADIO_OTHERS_INPUT_VALUE } from '~templates/Field/Radio/constants'

/**
 * An ObjectId that stays the same between test runs.
 *
 * A random ObjectId would change the reference files on every run.
 */
const objectIdFor = (name: string) =>
  new ObjectId(
    createHash('sha256').update(name).digest().subarray(0, 12),
  ).toHexString()

export const FORM_ID = objectIdFor('form')
export const WORKFLOW_STEP_IDS = [
  objectIdFor('workflow step 1'),
  objectIdFor('workflow step 2'),
]
export const NEXT_STEP_EMAIL = 'approver@example.com'
const TABLE_COLUMN_IDS = [
  objectIdFor('table column 1'),
  objectIdFor('table column 2'),
]
const UNANSWERED_FIELD_ID = objectIdFor('unanswered field')

/**
 * Field types that the form leaves out.
 */
export const FIELD_TYPES_NOT_COVERED: BasicField[] = [
  // The browser fills a children field from Myinfo data, which the test lacks.
  BasicField.Children,
]

export const COVERED_FIELD_TYPES = Object.values(BasicField).filter(
  (fieldType) => !FIELD_TYPES_NOT_COVERED.includes(fieldType),
)

const fieldId = (fieldType: BasicField) => objectIdFor(`${fieldType} field`)

const EXTRA_FIELD_PROPERTIES: Partial<
  Record<BasicField, Record<string, unknown>>
> = {
  [BasicField.Image]: {
    url: `${aws.imageBucketUrl}/image.png`,
    fileMd5Hash: 'image-md5-hash',
    name: 'image.png',
    size: '1 KB',
  },
  [BasicField.Dropdown]: { fieldOptions: ['Option A', 'Option B'] },
  [BasicField.Checkbox]: {
    fieldOptions: ['Option A', 'Option B'],
    othersRadioButton: true,
  },
  [BasicField.Radio]: {
    fieldOptions: ['Option A', 'Option B'],
    othersRadioButton: true,
  },
  [BasicField.Attachment]: { attachmentSize: '1' },
  [BasicField.Rating]: { ratingOptions: { steps: 5, shape: 'Heart' } },
  [BasicField.Table]: {
    minimumRows: 2,
    addMoreRows: false,
    columns: TABLE_COLUMN_IDS.map((_id, index) => ({
      _id,
      title: `Column ${index + 1}`,
      required: true,
      columnType: BasicField.ShortText,
      ValidationOptions: { selectedValidation: null, customVal: null },
    })),
  },
}

export const ATTACHMENT_FILE_NAME = 'document.pdf'
export const ATTACHMENT_CONTENT = Buffer.from('attachment contents')

/**
 * Answers in the shape the respondent's browser holds them.
 *
 * Section, statement and image fields take no answer.
 */
const ANSWERS: Partial<Record<BasicField, unknown>> = {
  [BasicField.Email]: { value: 'respondent@example.com' },
  [BasicField.Mobile]: { value: '+6598765432' },
  [BasicField.HomeNo]: '+6561234567',
  [BasicField.Number]: '42',
  [BasicField.Decimal]: '4.2',
  [BasicField.ShortText]: 'Short answer',
  [BasicField.LongText]: 'Long answer\nwith two lines',
  [BasicField.Dropdown]: 'Option A',
  [BasicField.CountryRegion]: 'SINGAPORE',
  [BasicField.YesNo]: 'Yes',
  [BasicField.Checkbox]: {
    value: ['Option A', CHECKBOX_OTHERS_INPUT_VALUE],
    othersInput: 'Other checkbox answer',
  },
  [BasicField.Radio]: {
    value: RADIO_OTHERS_INPUT_VALUE,
    othersInput: 'Other radio answer',
  },
  [BasicField.Date]: '09/09/2026',
  [BasicField.Rating]: '5',
  [BasicField.Nric]: 'S1234567D',
  [BasicField.Table]: [
    { [TABLE_COLUMN_IDS[0]]: 'Row 1 A', [TABLE_COLUMN_IDS[1]]: 'Row 1 B' },
    { [TABLE_COLUMN_IDS[0]]: 'Row 2 A', [TABLE_COLUMN_IDS[1]]: 'Row 2 B' },
  ],
  [BasicField.Uen]: 'T16LL0604C',
  [BasicField.Address]: {
    addressSubFields: {
      postalCode: '123456',
      blockNumber: '10',
      streetName: 'Main Street',
      buildingName: 'The Building',
      levelNumber: '05',
      unitNumber: '09',
    },
  },
  [BasicField.Signature]: { type: 'draw', value: [[[1, 2, 0.5]]] },
}

/**
 * One required field of every given type, plus one optional field.
 */
export const buildFormFields = (
  fieldTypes: BasicField[],
): Record<string, unknown>[] => [
  ...fieldTypes.map((fieldType) => ({
    _id: fieldId(fieldType),
    fieldType,
    title: `${fieldType} question`,
    description: '',
    required: true,
    disabled: false,
    ...EXTRA_FIELD_PROPERTIES[fieldType],
  })),
  {
    _id: UNANSWERED_FIELD_ID,
    fieldType: BasicField.ShortText,
    title: 'optional question that the respondent leaves blank',
    description: '',
    required: false,
    disabled: false,
  },
]

/**
 * An answer for every required field. The optional field stays blank.
 */
export const buildFormInputs = (
  fieldTypes: BasicField[],
): Record<string, unknown> => {
  const inputs: Record<string, unknown> = { [UNANSWERED_FIELD_ID]: '' }
  for (const fieldType of fieldTypes) {
    if (fieldType === BasicField.Attachment) {
      inputs[fieldId(fieldType)] = new File(
        [ATTACHMENT_CONTENT],
        ATTACHMENT_FILE_NAME,
        { type: 'application/pdf' },
      )
    } else if (fieldType in ANSWERS) {
      inputs[fieldId(fieldType)] = ANSWERS[fieldType]
    }
  }
  return inputs
}

export const ATTACHMENT_FIELD_ID = fieldId(BasicField.Attachment)
