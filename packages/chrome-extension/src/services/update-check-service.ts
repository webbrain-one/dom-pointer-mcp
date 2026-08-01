import { isNewerVersion } from '../utils/semver';
import { INTRANET_REGISTRY } from '../utils/install-prompt';

// 内网分发：扩展随 @jd/iramcli 全局包一起安装，更新检查直查 npm 私服。
// 更新方式统一为 `npm i -g @jd/iramcli@latest` 后在扩展页点「重新加载」。
export const NPM_PACKAGE_NAME = '@jd/iramcli';
export const NPM_REGISTRY = INTRANET_REGISTRY;
export const NPM_LATEST_URL = `${NPM_REGISTRY}/${NPM_PACKAGE_NAME}/latest`;

// 更新可用时给用户复制的安装命令（带 @latest）。
export const UPDATE_INSTALL_COMMAND =
  `npm install -g ${NPM_PACKAGE_NAME}@latest --registry=${NPM_REGISTRY}`;

export type UpdateStatus = 'up-to-date' | 'update-available' | 'error';

export type UpdateMessageKey =
  | 'popup.updateAvailable'
  | 'popup.updateUpToDate'
  | 'popup.updateError';

export interface UpdateCheckResult {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion?: string;
  installCommand?: string;
  messageKey: UpdateMessageKey;
  detail?: string;
}

export interface UpdateCheckDeps {
  getCurrentVersion: () => string;
  fetchLatestVersion: () => Promise<string>;
}

/**
 * Default dependencies: read the manifest version and query the npm intranet
 * registry for the latest published `@jd/iramcli` version.
 * @author zgx
 */
export function createDefaultUpdateCheckDeps(): UpdateCheckDeps {
  return {
    getCurrentVersion: () => chrome.runtime.getManifest().version,
    fetchLatestVersion: async () => {
      const response = await fetch(NPM_LATEST_URL, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`npm registry HTTP ${response.status}`);
      }
      const data = await response.json() as { version?: string };
      if (!data.version) {
        throw new Error('npm registry response missing version');
      }
      return data.version;
    },
  };
}

/**
 * Check for extension updates by comparing the manifest version against the
 * latest `@jd/iramcli` version published to the npm intranet registry.
 * @author zgx
 */
export async function checkExtensionUpdate(
  deps: UpdateCheckDeps = createDefaultUpdateCheckDeps(),
): Promise<UpdateCheckResult> {
  const currentVersion = deps.getCurrentVersion();

  try {
    const latestVersion = await deps.fetchLatestVersion();
    if (isNewerVersion(latestVersion, currentVersion)) {
      return {
        status: 'update-available',
        currentVersion,
        latestVersion,
        installCommand: UPDATE_INSTALL_COMMAND,
        messageKey: 'popup.updateAvailable',
      };
    }
    return {
      status: 'up-to-date',
      currentVersion,
      latestVersion,
      messageKey: 'popup.updateUpToDate',
    };
  } catch (error) {
    return {
      status: 'error',
      currentVersion,
      messageKey: 'popup.updateError',
      detail: (error as Error).message,
    };
  }
}
