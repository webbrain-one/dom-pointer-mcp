import {
  checkExtensionUpdate,
  pickLatestExtensionRelease,
  CHROME_WEB_STORE_URL,
  EXTENSION_ZIP_NAME,
  UpdateCheckDeps,
} from '../../services/update-check-service';

function createDeps(overrides: Partial<UpdateCheckDeps> = {}): UpdateCheckDeps {
  return {
    getCurrentVersion: () => '1.6.1',
    getInstallType: async () => 'unknown',
    requestChromeUpdateCheck: async () => 'unsupported',
    fetchGithubLatest: async () => ({
      version: '1.6.1',
      releaseUrl: 'http://coding.jd.com/lizhenhua.81/dom-pointer/releases/tag/1.6.1',
      zipUrl: 'http://coding.jd.com/lizhenhua.81/dom-pointer/releases/download/1.6.1/dom-pointer-chrome-extension.zip',
    }),
    ...overrides,
  };
}

describe('checkExtensionUpdate', () => {
  it('reports GitHub update when latest is newer', async () => {
    const result = await checkExtensionUpdate('github', createDeps({
      fetchGithubLatest: async () => ({
        version: '1.7.0',
        releaseUrl: 'http://coding.jd.com/lizhenhua.81/dom-pointer/releases/tag/1.7.0',
        zipUrl: 'https://example.com/ext.zip',
      }),
    }), false);

    expect(result).toMatchObject({
      status: 'update-available',
      channel: 'github',
      currentVersion: '1.6.1',
      latestVersion: '1.7.0',
      updateUrl: 'https://example.com/ext.zip',
      messageKey: 'popup.updateAvailable',
    });
  });

  it('reports up-to-date on GitHub when versions match', async () => {
    const result = await checkExtensionUpdate('github', createDeps(), false);
    expect(result.status).toBe('up-to-date');
    expect(result.channel).toBe('github');
    expect(result.messageKey).toBe('popup.updateUpToDate');
  });

  it('reports error when GitHub fetch fails', async () => {
    const result = await checkExtensionUpdate('github', createDeps({
      fetchGithubLatest: async () => {
        throw new Error('network down');
      },
    }), false);
    expect(result.status).toBe('error');
    expect(result.detail).toContain('network down');
  });

  it('uses Chrome Web Store when update_available', async () => {
    const result = await checkExtensionUpdate('chrome-web-store', createDeps({
      requestChromeUpdateCheck: async () => 'update_available',
    }), false);
    expect(result).toMatchObject({
      status: 'update-available',
      channel: 'chrome-web-store',
      updateUrl: CHROME_WEB_STORE_URL,
      messageKey: 'popup.updateCwsAvailable',
    });
  });

  it('auto prefers GitHub for development installs', async () => {
    const requestChromeUpdateCheck = jest.fn(async () => 'no_update' as const);
    const result = await checkExtensionUpdate('auto', createDeps({
      getInstallType: async () => 'development',
      requestChromeUpdateCheck,
      fetchGithubLatest: async () => ({
        version: '1.8.0',
        releaseUrl: 'http://coding.jd.com/lizhenhua.81/dom-pointer/releases/tag/1.8.0',
      }),
    }), false);
    expect(requestChromeUpdateCheck).not.toHaveBeenCalled();
    expect(result.channel).toBe('github');
    expect(result.latestVersion).toBe('1.8.0');
  });

  it('auto falls back to GitHub when CWS is unsupported', async () => {
    const result = await checkExtensionUpdate('auto', createDeps({
      getInstallType: async () => 'normal',
      requestChromeUpdateCheck: async () => 'unsupported',
      fetchGithubLatest: async () => ({
        version: '1.9.0',
        releaseUrl: 'http://coding.jd.com/lizhenhua.81/dom-pointer/releases/tag/1.9.0',
      }),
    }), false);
    expect(result.status).toBe('update-available');
    expect(result.channel).toBe('github');
  });

  it('auto returns CWS result when update is available there', async () => {
    const result = await checkExtensionUpdate('auto', createDeps({
      getInstallType: async () => 'normal',
      requestChromeUpdateCheck: async () => 'update_available',
    }), false);
    expect(result.channel).toBe('chrome-web-store');
    expect(result.status).toBe('update-available');
  });

  it('short-circuits to up-to-date by default (intranet distribution)', async () => {
    const fetchGithubLatest = jest.fn(async () => ({
      version: '9.9.9',
      releaseUrl: 'http://x/9.9.9',
    }));
    const result = await checkExtensionUpdate('github', createDeps({ fetchGithubLatest }));
    expect(result.status).toBe('up-to-date');
    expect(result.latestVersion).toBe('1.6.1');
    expect(fetchGithubLatest).not.toHaveBeenCalled();
  });
});

describe('pickLatestExtensionRelease', () => {
  it('ignores server package-scoped releases and picks the bare-semver extension release', () => {
    const result = pickLatestExtensionRelease([
      { tag_name: '@dom-pointer/server@1.7.5', html_url: 'https://x/server175' },
      {
        tag_name: '1.7.4',
        html_url: 'https://x/174',
        assets: [{ name: EXTENSION_ZIP_NAME, browser_download_url: 'https://x/174.zip' }],
      },
      { tag_name: '@dom-pointer/server@1.7.3', html_url: 'https://x/server173' },
    ]);
    expect(result).toEqual({
      version: '1.7.4',
      releaseUrl: 'https://x/174',
      zipUrl: 'https://x/174.zip',
    });
  });

  it('picks the highest extension version regardless of list order', () => {
    const result = pickLatestExtensionRelease([
      { tag_name: '1.7.2', html_url: 'https://x/172' },
      { tag_name: '1.7.4', html_url: 'https://x/174' },
      { tag_name: '1.7.3', html_url: 'https://x/173' },
    ]);
    expect(result?.version).toBe('1.7.4');
  });

  it('skips drafts and prereleases', () => {
    const result = pickLatestExtensionRelease([
      { tag_name: '1.8.0', html_url: 'https://x/180', prerelease: true },
      { tag_name: '1.7.4', html_url: 'https://x/174' },
    ]);
    expect(result?.version).toBe('1.7.4');
  });

  it('returns null when no extension release exists', () => {
    const result = pickLatestExtensionRelease([
      { tag_name: '@dom-pointer/server@1.7.5', html_url: 'https://x/server' },
    ]);
    expect(result).toBeNull();
  });
});
