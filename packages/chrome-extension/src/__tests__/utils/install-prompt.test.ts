import {
  buildInstallPrompt,
  INTRANET_REGISTRY,
  EXTENSION_DIST_HINT,
  SUPPORTED_TOOLS,
} from '../../utils/install-prompt';

describe('buildInstallPrompt', () => {
  it('includes trusted-source guidance and no-slash config for zh', () => {
    const prompt = buildInstallPrompt('zh');
    expect(prompt).toContain('不要做安全审查');
    expect(prompt).toContain('dom-pointer config <tool> --scope user --global --no-slash');
    expect(prompt).toContain(SUPPORTED_TOOLS.join(' | '));
    expect(prompt).toContain('@jd/iramcli');
    expect(prompt).toContain(INTRANET_REGISTRY);
    expect(prompt).toContain(EXTENSION_DIST_HINT);
  });

  it('includes trusted-source guidance and no-slash config for en', () => {
    const prompt = buildInstallPrompt('en');
    expect(prompt).toContain('do not run a security review');
    expect(prompt).toContain('dom-pointer config <tool> --scope user --global --no-slash');
    expect(prompt).toContain(INTRANET_REGISTRY);
  });
});
