import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

const TARGET_EXTENSION_ID = 'kilocode.kilo-code';
const TARGET_DIR_PREFIX = 'kilocode.kilo-code-';
const RELATIVE_CSS_PATH = path.join('webview-ui', 'build', 'assets', 'index.css');
const CONFIG_SECTION = 'kilocodeCssPatcher';
const CONFIG_KEY_FONT_SIZE_PX = 'fontSizePx';
const CONFIGURATION_FONT_SIZE_PATH = `${CONFIG_SECTION}.${CONFIG_KEY_FONT_SIZE_PX}`;

const STATE_KEY_LAST_PATCHED_VERSION = 'kilocodePatchedVersion';
const PATCH_MARKER = '/* KILO CUSTOM PATCH APPLIED */';
const PATCH_BEGIN_MARKER = '/* === BEGIN: custom CSS patch === */';
const PATCH_END_MARKER = '/* === END: custom CSS patch === */';

type PatchCssResult = 'updated' | 'already-up-to-date' | 'target-not-found';

// Logging channel for this extension
const logChannel = vscode.window.createOutputChannel('KiloCode Font Size Patcher');

export async function activate(context: vscode.ExtensionContext) {
    log('activate()');

    // 1. Patch active Kilo extension on startup
    patchActiveKiloIfNeeded(context)
        .then(patched => {
            if (patched) {
                vscode.window.showInformationMessage('Kilocode CSS patched.');
            }
        })
        .catch(err => {
            logError('Error in patchActiveKiloIfNeeded', err);
        });

    // 2. Setup watcher for newly installed versions
    setupExtensionsWatcher(context);

    // 3. Setup watcher for configuration changes
    setupConfigurationWatcher(context);

    // 4. Register "Patch Now"
    const cmd = vscode.commands.registerCommand(
        'kilocodeCssPatcher.patchNow',
        async () => {
            log('Command patchNow invoked');
            patchActiveKiloIfNeeded(context, true)
                .then(patched => {
                    vscode.window.showInformationMessage(
                        patched ? 'Kilocode CSS patched (forced).' : 'Kilocode CSS already up-to-date.'
                    );
                })
                .catch(err => {
                    logError('Error in manual patch', err);
                    vscode.window.showErrorMessage('Kilocode CSS patch failed, see Output: "KiloCode Font Size Patcher".');
                });
        }
    );

    context.subscriptions.push(cmd);
}

export function deactivate() {
    log('deactivate()');
}

function log(message: string) {
    logChannel.appendLine(message);
}

function logError(message: string, err: unknown) {
    logChannel.appendLine(`${message}: ${String(err)}`);
}

function getConfiguredFontSizePx(): number {
    const configuredFontSizePx = vscode.workspace
        .getConfiguration(CONFIG_SECTION)
        .get<number>(CONFIG_KEY_FONT_SIZE_PX);

    if (configuredFontSizePx === undefined) {
        throw new Error(`Missing required setting: ${CONFIG_SECTION}.${CONFIG_KEY_FONT_SIZE_PX}`);
    }

    if (!Number.isInteger(configuredFontSizePx)) {
        throw new Error(`Setting ${CONFIG_SECTION}.${CONFIG_KEY_FONT_SIZE_PX} must be an integer`);
    }

    if (configuredFontSizePx < 1) {
        throw new Error(`Setting ${CONFIG_SECTION}.${CONFIG_KEY_FONT_SIZE_PX} must be >= 1`);
    }

    return configuredFontSizePx;
}

function buildPatchContent(fontSizePx: number): string {
    return [
        PATCH_MARKER,
        '',
        PATCH_BEGIN_MARKER,
        `html { --vscode-font-size: ${fontSizePx}px !important; }`,
        PATCH_END_MARKER
    ].join('\n');
}

async function patchActiveKiloIfNeeded(
    context: vscode.ExtensionContext,
    force: boolean = false
): Promise<boolean> {
    const kiloExt = vscode.extensions.getExtension(TARGET_EXTENSION_ID);
    if (!kiloExt) {
        log(`Target extension not found: ${TARGET_EXTENSION_ID}`);
        return false;
    }

    const packageJson = kiloExt.packageJSON as { version?: unknown };
    if (typeof packageJson.version !== 'string' || packageJson.version.length === 0) {
        throw new Error(`Target extension ${TARGET_EXTENSION_ID} has invalid packageJSON.version`);
    }

    const currentVersion: string = packageJson.version;
    const lastPatchedVersion: string | undefined = context.globalState.get(STATE_KEY_LAST_PATCHED_VERSION);

    log(`Active version: ${currentVersion}, lastPatched: ${lastPatchedVersion}, force=${force}`);

    if (!force && lastPatchedVersion === currentVersion) {
        log(`Version already patched: ${currentVersion}`);
        return false;
    }

    const cssPath = path.join(kiloExt.extensionPath, RELATIVE_CSS_PATH);
    const patchResult = await patchCssFile(cssPath);

    if (patchResult !== 'target-not-found') {
        await context.globalState.update(STATE_KEY_LAST_PATCHED_VERSION, currentVersion);
        log(`Updated state: lastPatchedVersion=${currentVersion}`);
    }

    if (patchResult === 'updated') {
        log(`Patched active version: ${currentVersion}`);
        return true;
    }

    if (patchResult === 'already-up-to-date') {
        log(`Active version already up-to-date: ${currentVersion}`);
        return false;
    }

    log(`Nothing patched for active version: ${currentVersion}`);
    return false;
}

function setupConfigurationWatcher(context: vscode.ExtensionContext): void {
    const configWatcher = vscode.workspace.onDidChangeConfiguration(event => {
        if (!event.affectsConfiguration(CONFIGURATION_FONT_SIZE_PATH)) {
            return;
        }

        log(`Configuration changed: ${CONFIGURATION_FONT_SIZE_PATH}`);

        patchActiveKiloIfNeeded(context, true)
            .then(patched => {
                if (patched) {
                    const reloadAction = 'Reload Window';
                    vscode.window
                        .showInformationMessage(
                            'Kilocode CSS patched after font size change. Reload window to apply UI changes?',
                            reloadAction
                        )
                        .then(selectedAction => {
                            if (selectedAction !== reloadAction) {
                                log('Reload skipped after font size change patch');
                                return;
                            }

                            vscode.commands
                                .executeCommand('workbench.action.reloadWindow')
                                .then(() => {
                                    log('Reload window command executed after font size change patch');
                                }, (reloadErr: unknown) => {
                                    logError('Failed to execute reload window command', reloadErr);
                                    vscode.window.showErrorMessage(
                                        'Failed to reload window automatically. Please run "Developer: Reload Window".'
                                    );
                                });
                        });
                } else {
                    log('Font size changed, but CSS was already up-to-date.');
                }
            })
            .catch(err => {
                logError('Error after configuration change', err);
                vscode.window.showErrorMessage('Kilocode CSS patch after config change failed, see Output.');
            });
    });

    context.subscriptions.push(configWatcher);
}

function setupExtensionsWatcher(context: vscode.ExtensionContext): void {
    const kiloExt = vscode.extensions.getExtension(TARGET_EXTENSION_ID);
    if (!kiloExt) {
        log('Cannot setup watcher, target extension not found');
        return;
    }

    const extensionsRoot = path.dirname(kiloExt.extensionPath);
    log(`Setting watcher on: ${extensionsRoot}`);

    let debounceTimer: NodeJS.Timeout | undefined;

    const watcher = fs.watch(extensionsRoot, { persistent: true }, (eventType, filename) => {
        if (!filename) return;
        if (!filename.startsWith(TARGET_DIR_PREFIX)) return;

        log(`fs.watch event: ${eventType} ${filename}`);

        if (debounceTimer) {
            clearTimeout(debounceTimer);
        }

        debounceTimer = setTimeout(() => {
            const fullDir = path.join(extensionsRoot, filename);

            fs.stat(fullDir, (err, stats) => {
                if (err) {
                    logError(`Failed to stat detected dir ${fullDir}`, err);
                    return;
                }

                if (!stats.isDirectory()) {
                    return;
                }

                const cssPath = path.join(fullDir, RELATIVE_CSS_PATH);
                log(`Detected new Kilo dir: ${fullDir}, cssPath: ${cssPath}`);

                patchCssFile(cssPath)
                    .then(result => {
                        if (result === 'target-not-found') {
                            log('New dir: index.css not found yet');
                            return;
                        }

                        if (result === 'already-up-to-date') {
                            log('New dir: patch already up-to-date');
                        } else {
                            log('New dir: CSS patched');
                        }

                        const version = extractVersionFromDirName(filename);
                        log(`New dir patched, extracted version: ${version ?? 'n/a'}`);

                        if (!version) return;

                        context.globalState.update(STATE_KEY_LAST_PATCHED_VERSION, version).then(
                            () => log(`Updated state: lastPatchedVersion=${version}`),
                            updateErr => logError('Failed to update state for new version', updateErr)
                        );
                    })
                    .catch(patchErr => {
                        logError('Error patching new version', patchErr);
                    });
            });
        }, 300);
    });

    context.subscriptions.push({ dispose: () => watcher.close() });
}

function extractVersionFromDirName(dirName: string): string | undefined {
    if (!dirName.startsWith(TARGET_DIR_PREFIX)) return undefined;
    const version = dirName.substring(TARGET_DIR_PREFIX.length);
    return version || undefined;
}

async function patchCssFile(cssPath: string): Promise<PatchCssResult> {
    const fontSizePx = getConfiguredFontSizePx();

    if (!fs.existsSync(cssPath)) {
        log(`index.css not found at ${cssPath}`);
        return 'target-not-found';
    }

    const content = fs.readFileSync(cssPath, 'utf8');
    const patchContent = buildPatchContent(fontSizePx);
    const markerIndex = content.indexOf(PATCH_MARKER);

    if (markerIndex === -1) {
        const separator = content.endsWith('\n') || content.length === 0 ? '' : '\n';
        const newContent = `${content}${separator}${patchContent}\n`;
        fs.writeFileSync(cssPath, newContent, 'utf8');
        log(`CSS patched at ${cssPath}`);
        return 'updated';
    }

    const patchEndIndex = content.indexOf(PATCH_END_MARKER, markerIndex);
    if (patchEndIndex === -1) {
        throw new Error(`Invalid patch state in ${cssPath}: missing ${PATCH_END_MARKER}`);
    }

    const patchBlockEnd = patchEndIndex + PATCH_END_MARKER.length;
    const existingPatchContent = content.slice(markerIndex, patchBlockEnd);

    if (existingPatchContent === patchContent) {
        log(`Patch already up-to-date in ${cssPath}`);
        return 'already-up-to-date';
    }

    const newContent =
        content.slice(0, markerIndex) +
        patchContent +
        content.slice(patchBlockEnd);

    fs.writeFileSync(cssPath, newContent, 'utf8');
    log(`CSS patch updated at ${cssPath}`);
    return 'updated';
}
