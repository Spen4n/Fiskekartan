import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

export async function openBrowser() {
  // Prefer an explicit executable, then a locally installed Edge/Chrome.
  const paths =
    process.platform === 'win32'
      ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
          .filter(Boolean)
          .flatMap((dir) => [
            join(dir, 'Microsoft/Edge/Application/msedge.exe'),
            join(dir, 'Google/Chrome/Application/chrome.exe'),
          ])
      : [
          '/usr/bin/chromium',
          '/usr/bin/google-chrome',
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        ]
  let executablePath = process.env.COMPENDIUM_BROWSER
  if (!executablePath) {
    for (const path of paths) {
      try {
        await access(path)
        executablePath = path
        break
      } catch {
        /* try the next browser */
      }
    }
  }
  if (!executablePath)
    throw new Error('Set COMPENDIUM_BROWSER to a local Chrome, Chromium or Edge executable.')
  return chromium.launch({
    executablePath,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
}
