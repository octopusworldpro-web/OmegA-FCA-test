'use strict'

const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const nodeGypDir = path.join(root, 'node_modules', 'node-gyp')
const installPath = path.join(nodeGypDir, 'lib', 'install.js')
const nodeGypPackage = JSON.parse(fs.readFileSync(path.join(nodeGypDir, 'package.json'), 'utf8'))
const tarPackagePath = path.join(nodeGypDir, 'node_modules', 'tar', 'package.json')
const tarPackage = JSON.parse(fs.readFileSync(tarPackagePath, 'utf8'))

if (nodeGypPackage.version !== '12.4.0' || tarPackage.version !== '8.0.5') {
  throw new Error(`Unexpected node-gyp/tar pair: node-gyp@${nodeGypPackage.version}, tar@${tarPackage.version}`)
}

let source = fs.readFileSync(installPath, 'utf8')
const oldImport = "const { Transform, promises: { pipeline } } = require('stream')"
const newImport = "const { Transform, promises: { finished, pipeline } } = require('stream')"

const oldExtract = `            await pipeline(
              res.body,
              // content checksum
              new ShaSum((_, checksum) => {
                const filename = path.basename(release.tarballUrl).trim()
                contentShasums[filename] = checksum
                log.verbose('content checksum', filename, checksum)
              }),
              tar.extract({
                strip: 1,
                cwd: tarExtractDir,
                filter: isValid,
                onwarn
              })
            )`

const newExtract = `            await pipeline(
              res.body,
              // content checksum
              new ShaSum((_, checksum) => {
                const filename = path.basename(release.tarballUrl).trim()
                contentShasums[filename] = checksum
                log.verbose('content checksum', filename, checksum)
              }),
              async (source) => {
                await tar.extract({
                  // tar stops reading at the end of the archive, which must not close the download
                  input: source.iterator({ destroyOnReturn: false }),
                  strip: 1,
                  cwd: tarExtractDir,
                  filter: isValid,
                  onwarn
                })
                // read what is left, the checksum covers the whole download
                await finished(source.resume())
              }
            )`

if (source.includes(newImport) && source.includes('input: source.iterator({ destroyOnReturn: false })')) {
  process.stdout.write('node-gyp 12 tar 8 compatibility patch already applied\\n')
  process.exit(0)
}

if (source.split(oldImport).length !== 2 || source.split(oldExtract).length !== 2) {
  throw new Error('node-gyp 12.4.0 install.js did not match the reviewed upstream patch context; refusing to modify it')
}

source = source.replace(oldImport, newImport).replace(oldExtract, newExtract)
if (!source.includes(newImport) || !source.includes('input: source.iterator({ destroyOnReturn: false })') || !source.includes('await finished(source.resume())')) {
  throw new Error('Patched node-gyp source failed post-write validation')
}

fs.writeFileSync(installPath, source)
process.stdout.write('Applied reviewed node-gyp 12.4.0 backport for tar 8 stream extraction\\n')
