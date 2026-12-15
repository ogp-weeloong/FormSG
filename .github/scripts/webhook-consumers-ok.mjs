// Sets the "Webhook consumers OK" status on a webhook payload test PR.
// See apps/backend/src/app/modules/webhook/__tests__/webhook-payload/README.md.
import { readFileSync } from 'node:fs'

const TEST_DIR =
  'apps/backend/src/app/modules/webhook/__tests__/webhook-payload'
const REFERENCE_FILES_DIR = `${TEST_DIR}/reference-files/`
const STATUS_CONTEXT = 'Webhook consumers OK'
const LABEL = 'webhook-payload'
const OK_COMMENT = /^ok\b/i
const PAGE_SIZE = 100
const FORMSG_TEAM_ROLES = ['admin', 'maintain', 'write']

const {
  GITHUB_API_URL,
  GITHUB_EVENT_NAME,
  GITHUB_EVENT_PATH,
  GITHUB_REPOSITORY,
  GITHUB_SERVER_URL,
  GITHUB_TOKEN,
} = process.env

const api = async (path, { method = 'GET', body } = {}) => {
  const response = await fetch(
    `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`,
    {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: body && JSON.stringify(body),
    },
  )
  if (!response.ok) {
    throw new Error(`${method} ${path} returned ${response.status}`)
  }
  return response.json()
}

const listAll = async (path) => {
  const separator = path.includes('?') ? '&' : '?'
  const items = []
  for (let page = 1; ; page++) {
    const pageItems = await api(
      `${path}${separator}per_page=${PAGE_SIZE}&page=${page}`,
    )
    items.push(...pageItems)
    if (pageItems.length < PAGE_SIZE) return items
  }
}

const instructionsComment = (readmeUrl) =>
  [
    'This PR changes webhook payload reference files.',
    '',
    '- **Webhook consumers**: review the changed files. Comment "OK" when your code handles the change.',
    `- **FormSG team**: merge after the \`${STATUS_CONTEXT}\` status passes. See the [README](${readmeUrl}).`,
  ].join('\n')

// Matches .github/actions/formsg-team-member.
const isFormsgTeamMember = async (username) => {
  const { role_name: role } = await api(`/collaborators/${username}/permission`)
  return FORMSG_TEAM_ROLES.includes(role)
}

const main = async () => {
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'))
  const isComment = GITHUB_EVENT_NAME === 'issue_comment'
  if (isComment && !OK_COMMENT.test(event.comment.body.trim())) return

  const pr = isComment
    ? await api(`/pulls/${event.issue.number}`)
    : event.pull_request
  const sha = pr.head.sha

  const statuses = (await listAll(`/commits/${sha}/statuses`)).filter(
    ({ context }) => context === STATUS_CONTEXT,
  )
  // Only a webhook payload test PR has this status.
  if (isComment && statuses.length === 0) return

  const fileNames = (await listAll(`/pulls/${pr.number}/files`)).map(
    ({ filename }) => filename,
  )
  // A code PR holds reference file changes after a webhook payload test PR merges into it.
  if (!fileNames.every((name) => name.startsWith(REFERENCE_FILES_DIR))) return

  // An "OK" from before the latest push covers an older payload.
  const waitingSince = statuses.map(({ created_at }) => created_at).sort()[0]
  const comments = waitingSince
    ? await listAll(`/issues/${pr.number}/comments?since=${waitingSince}`)
    : []
  const okUsernames = [
    ...new Set(
      comments
        .filter(
          ({ created_at, body, user }) =>
            created_at >= waitingSince &&
            user.type === 'User' &&
            OK_COMMENT.test(body.trim()),
        )
        .map(({ user }) => user.login),
    ),
  ]
  let webhookConsumer
  for (const username of okUsernames) {
    if (!(await isFormsgTeamMember(username))) {
      webhookConsumer = username
      break
    }
  }

  const readmeUrl = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/blob/${event.repository.default_branch}/${TEST_DIR}/README.md#webhook-payload-test-pr`

  if (!isComment) {
    await api(`/issues/${pr.number}/labels`, {
      method: 'POST',
      body: { labels: [LABEL] },
    })
    // A push resets the status, but a second copy of the instructions adds nothing.
    if (event.action !== 'synchronize') {
      await api(`/issues/${pr.number}/comments`, {
        method: 'POST',
        body: { body: instructionsComment(readmeUrl) },
      })
    }
  }

  await api(`/statuses/${sha}`, {
    method: 'POST',
    body: {
      state: webhookConsumer ? 'success' : 'pending',
      context: STATUS_CONTEXT,
      description: webhookConsumer
        ? `${webhookConsumer} said OK`
        : 'Waiting for a webhook consumer to comment OK',
      target_url: readmeUrl,
    },
  })
}

await main()
