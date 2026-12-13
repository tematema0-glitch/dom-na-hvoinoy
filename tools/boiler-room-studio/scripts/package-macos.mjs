import { chmod, cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
const dest=resolve(process.argv[2]??'package-macos')
const arm64=process.argv[3]
const license=process.argv[4]
if(!arm64||!license)throw Error('Использование: node scripts/package-macos.mjs <папка> <Mach-O arm64> <лицензия Go>')
const name='BOILER ROOM STUDIO 3.3.1.app'
const app=join(dest,name,'Contents')
await mkdir(join(app,'MacOS'),{recursive:true})
await mkdir(join(app,'Resources'),{recursive:true})
await cp('dist',join(app,'Resources','dist'),{recursive:true})
await cp(arm64,join(app,'MacOS','boiler-room-studio'))
await chmod(join(app,'MacOS','boiler-room-studio'),0o755)
await cp(license,join(app,'Resources','Go-LICENSE.txt'))
await writeFile(join(app,'PkgInfo'),'APPL????')
const png=await readFile('public/icon-large.png')
const header=Buffer.alloc(16)
header.write('icns',0);header.writeUInt32BE(png.length+16,4)
header.write('ic09',8);header.writeUInt32BE(png.length+8,12)
await writeFile(join(app,'Resources','Studio.icns'),Buffer.concat([header,png]))
await writeFile(join(app,'Info.plist'),`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>BOILER ROOM STUDIO</string>
<key>CFBundleDisplayName</key><string>BOILER ROOM STUDIO 3.3.1</string>
<key>CFBundleIdentifier</key><string>studio.boilerroom.local</string>
<key>CFBundleIconFile</key><string>Studio.icns</string>
<key>CFBundleExecutable</key><string>boiler-room-studio</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>3.3.1</string>
<key>CFBundleVersion</key><string>331</string>
<key>LSMinimumSystemVersion</key><string>12.0</string>
<key>LSUIElement</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>`)
await cp('Запустить.command',join(dest,'Запустить.command'))
await chmod(join(dest,'Запустить.command'),0o755)
await writeFile(join(dest,'ИНСТРУКЦИЯ.md'),await readFile('README.md','utf8'))
