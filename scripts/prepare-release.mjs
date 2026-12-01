import fs from 'node:fs/promises'
import process from 'node:process'

const ref = process.env.RELEASE_REF ?? ''
const match = /^refs\/tags\/v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?)$/.exec(ref)
if (match?.[0] !== ref || match[2]?.split('.').some(identifier => /^0\d+$/.test(identifier)))
  throw new Error('Select a version tag such as v1.2.3 or v1.2.3-beta.1.')

const [, version, prerelease] = match
const packageFile = 'package.json'
const notesFile = 'docs/release-notes.md'
const metadata = JSON.parse(await fs.readFile(packageFile, 'utf8'))
const notes = await fs.readFile(notesFile, 'utf8')
const title = `## TaiM ${version}`
const body = notes.trimStart()
const firstLine = body.split(/\r?\n/, 1)[0]

metadata.version = version
await fs.writeFile(packageFile, `${JSON.stringify(metadata, null, 2)}\n`)
// Older tags already carry their own versioned release notes.
if (firstLine !== title)
  await fs.writeFile(notesFile, `${title}\n\n${body}`)

if (process.env.GITHUB_OUTPUT)
  await fs.appendFile(process.env.GITHUB_OUTPUT, `tag=v${version}\nversion=${version}\nprerelease=${Boolean(prerelease)}\n`)
