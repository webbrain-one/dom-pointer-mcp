import {
  checkExtensionUpdate,
  UPDATE_INSTALL_COMMAND,
  UpdateCheckDeps,
} from '../../services/update-check-service';

function createDeps(overrides: Partial<UpdateCheckDeps> = {}): UpdateCheckDeps {
  return {
    getCurrentVersion: () => '1.6.1',
    fetchLatestVersion: async () => '1.6.1',
    ...overrides,
  };
}

describe('checkExtensionUpdate', () => {
  it('reports update-available with install command when npm latest is newer', async () => {
    const result = await checkExtensionUpdate(createDeps({
      fetchLatestVersion: async () => '1.7.0',
    }));

    expect(result).toMatchObject({
      status: 'update-available',
      currentVersion: '1.6.1',
      latestVersion: '1.7.0',
      installCommand: UPDATE_INSTALL_COMMAND,
      messageKey: 'popup.updateAvailable',
    });
  });

  it('includes @latest in the install command', () => {
    expect(UPDATE_INSTALL_COMMAND).toContain('@jd/iramcli@latest');
  });

  it('reports up-to-date when versions match', async () => {
    const result = await checkExtensionUpdate(createDeps());
    expect(result.status).toBe('up-to-date');
    expect(result.latestVersion).toBe('1.6.1');
    expect(result.messageKey).toBe('popup.updateUpToDate');
  });

  it('reports up-to-date when the registry version is older', async () => {
    const result = await checkExtensionUpdate(createDeps({
      fetchLatestVersion: async () => '1.5.0',
    }));
    expect(result.status).toBe('up-to-date');
  });

  it('reports error when the registry fetch fails', async () => {
    const result = await checkExtensionUpdate(createDeps({
      fetchLatestVersion: async () => {
        throw new Error('network down');
      },
    }));
    expect(result.status).toBe('error');
    expect(result.detail).toContain('network down');
  });
});
