import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'taim-release-'))
const version = '1.2.3-beta.2'
const packageFile = path.join(temporary, 'package.json')
const notesFile = path.join(temporary, 'docs', 'release-notes.md')
const stepOutput = path.join(temporary, 'step-output.txt')
await fs.mkdir(path.dirname(notesFile))
await fs.writeFile(packageFile, JSON.stringify({ name: 'taim', version: '0.0.1' }))
await fs.writeFile(notesFile, '- Package fixes.\n')

function prepare(ref) {
  return spawnSync(process.execPath, [path.resolve('scripts/prepare-release.mjs')], {
    cwd: temporary,
    encoding: 'utf8',
    env: { ...process.env, RELEASE_REF: ref, GITHUB_OUTPUT: stepOutput },
  })
}
for (const ref of ['refs/heads/v1.2.3', 'refs/tags/v1.2', 'refs/tags/v1.2.3-beta.02'])
  assert.notEqual(prepare(ref).status, 0)
assert.equal(JSON.parse(await fs.readFile(packageFile, 'utf8')).version, '0.0.1')
await assert.rejects(fs.access(stepOutput), { code: 'ENOENT' })

const stableNotes = '## TaiM 1.2.3\n\n- Previously published notes.\n'
await fs.writeFile(notesFile, stableNotes)
const stable = prepare('refs/tags/v1.2.3')
assert.equal(stable.status, 0, stable.stderr)
assert.equal(await fs.readFile(stepOutput, 'utf8'), 'tag=v1.2.3\nversion=1.2.3\nprerelease=false\n')
assert.equal(await fs.readFile(notesFile, 'utf8'), stableNotes)

await fs.writeFile(notesFile, '- Package fixes.\n')
await fs.writeFile(stepOutput, '')
const beta = prepare(`refs/tags/v${version}`)
assert.equal(beta.status, 0, beta.stderr)
assert.equal(await fs.readFile(stepOutput, 'utf8'), `tag=v${version}\nversion=${version}\nprerelease=true\n`)
assert.deepEqual(JSON.parse(await fs.readFile(packageFile, 'utf8')), { name: 'taim', version })
const releaseNotes = await fs.readFile(notesFile, 'utf8')
assert.equal(releaseNotes, `## TaiM ${version}\n\n- Package fixes.\n`)

const output = path.join(temporary, 'release', version)
await fs.mkdir(output, { recursive: true })
const name = `TaiM-Windows-${version}-Setup.exe`
const body = Buffer.from('Release verification fixture; never executed')
const sha512 = createHash('sha512').update(body).digest('base64')
const manifest = { version, path: name, sha512, releaseNotes, files: [{ url: name, sha512, size: body.length }] }
await fs.writeFile(path.join(output, name), body)
await fs.writeFile(path.join(output, `${name}.blockmap`), 'blockmap fixture')
await fs.writeFile(path.join(output, 'latest.yml'), JSON.stringify(manifest))
await fs.writeFile(path.join(output, 'builder-debug.yml'), 'debug:\n  reason: diagnostic output, not an update manifest\n')
await fs.writeFile(path.join(output, 'TaiM-Browser-Extension.zip'), 'public extension fixture')
function verify() {
  return spawnSync(process.execPath, [path.resolve('scripts/verify-release.mjs')], {
    cwd: temporary,
    encoding: 'utf8',
    env: { ...process.env, RELEASE_TAG: `v${version}` },
  })
}
const valid = verify()
assert.equal(valid.status, 0, valid.stderr)
assert.equal((await fs.readFile(path.join(output, 'SHA256SUMS.txt'), 'utf8')).includes('builder-debug'), false)
assert.ok((await fs.readFile(path.join(output, 'SHA256SUMS.txt'), 'utf8')).includes('TaiM-Browser-Extension.zip'))
await fs.writeFile(path.join(output, name), 'tampered installer')
const invalid = verify()
assert.notEqual(invalid.status, 0)
assert.ok(invalid.stderr.includes('Installer checksum mismatch'))
console.log('Release verification passed: tag version, release notes, update metadata and installer checksums.')
