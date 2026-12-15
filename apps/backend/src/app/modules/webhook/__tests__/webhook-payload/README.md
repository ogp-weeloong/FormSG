# Webhook payload test

This test submits one form through the real submission route. It captures the
webhook, decrypts it with the SDK, and compares the result with a committed
reference file.

## Why this test exists

Webhook consumers parse the webhook payload that FormSG sends. Their code runs
outside this repo, so no FormSG test fails when a payload change breaks them.

In 2026, three payload changes broke a webhook consumer. In each case, a form
moved from storage mode to MRF and sent a different payload. For example, the
key `uinFin` became `uinFin (Step 1)`.

- The test fails when a code change alters the payload.
- The reference files show webhook consumers the exact payload for each
  payload format and login type.

## Reference files

The `reference-files` directory holds one file per payload format and login
type.

| File                       | Form         | Payload format | Login               |
| -------------------------- | ------------ | -------------- | ------------------- |
| `mrf-v4.no-login.json`     | MRF          | V4             | None                |
| `mrf-v4.myinfo.json`       | MRF          | V4             | Singpass (Myinfo)   |
| `mrf-v4.corppass.json`     | MRF          | V4             | Singpass (Corppass) |
| `mrf-v1.no-login.json`     | MRF          | V1             | None                |
| `mrf-v1.myinfo.json`       | MRF          | V1             | Singpass (Myinfo)   |
| `mrf-v1.corppass.json`     | MRF          | V1             | Singpass (Corppass) |
| `storage-v1.no-login.json` | Storage mode | V1             | None                |
| `storage-v1.singpass.json` | Storage mode | V1             | Singpass            |
| `storage-v1.myinfo.json`   | Storage mode | V1             | Singpass (Myinfo)   |
| `storage-v1.corppass.json` | Storage mode | V1             | Singpass (Corppass) |

An MRF form does not support Singpass login without Myinfo.

Each file has two keys.

| Key                | Content                                                   |
| ------------------ | --------------------------------------------------------- |
| `webhookBody`      | The JSON body that FormSG posts to the webhook URL.       |
| `decryptedContent` | What the SDK returns when it decrypts `webhookBody.data`. |

A placeholder in angle brackets replaces each value that differs between test
runs, e.g. `<submission ID>`.

## What the form holds

- One required field of every field type in `BasicField`, each with an answer.
  The children field is the exception. See [Limits](#limits).
- One optional field that the respondent leaves blank.
- For an MRF form with V4 format, a workflow with two steps. The test submits
  the first step.
- For an MRF form with V1 format, a workflow with one step. FormSG sends V1
  only for a one-step workflow.
- For a form with login, the setting that collects the respondent's NRIC, FIN
  or UEN. Without it, the payload holds none of them.

`helpers/form.ts` defines the fields and the answers.

## When the test fails

The webhook payload differs from a reference file.

1. Decide whether the change is intended. If it is not, fix the code.
2. If it is intended, open a webhook payload test PR.

## Webhook payload test PR

A webhook payload test PR shows webhook consumers the exact payload change
before it ships. It changes only reference files.

1. Create a branch from your code PR's branch.
2. Update the reference files:

   ```sh
   UPDATE_WEBHOOK_REFERENCE_FILES=true pnpm test:backend webhook-payload.spec
   ```

3. Commit only the reference files.
4. Open a PR against your code PR's branch.
5. Send the PR link to each webhook consumer that the change affects.
6. Wait for the `Webhook consumers OK` status to pass.
7. Merge the webhook payload test PR into your code PR's branch. Then merge
   your code PR.

The test fails on your code PR until step 7.

`jest -u` does not update a reference file.

### `Webhook consumers OK` status

A workflow sets this status on a PR that changes only reference files.

- The status is pending until a webhook consumer comments "OK".
- The workflow treats an account without write access to this repo as a
  webhook consumer.
- A new push sets the status back to pending.
- The status does not block the merge.

The workflow also adds the `webhook-payload` label, so a webhook consumer can
find these PRs.

## When you add a field type

The test fails until the form holds the new field type.

1. Add the field type and its answer to `helpers/form.ts`.
2. Open a webhook payload test PR.

## Limits

- The form has no children field. The browser fills that field from Myinfo
  data, which the test does not provide.
- The test covers the first send. It does not cover retries.
- The test decrypts with the SDK in this repo. A webhook consumer on an older
  SDK version can get different decrypted content.
- S3, the virus scanner, the mail server and the webhook consumer's server are
  replaced. All other backend code is real.
