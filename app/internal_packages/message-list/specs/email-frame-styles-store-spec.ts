import { EmailFrameStylesStore } from '../lib/email-frame-styles-store';

describe('EmailFrameStylesStore', () => {
  let store: EmailFrameStylesStore;
  let coreSheet: HTMLStyleElement;
  let themeSheet: HTMLStyleElement;

  beforeEach(() => {
    coreSheet = document.createElement('style');
    coreSheet.setAttribute('source-path', '/static/style/email-frame.less');
    coreSheet.innerText = '.ignore-in-parent-frame body { font-family: test; }';
    document.head.appendChild(coreSheet);

    themeSheet = document.createElement('style');
    themeSheet.setAttribute('source-path', '/themes/example/email-frame.less');
    themeSheet.innerText = '.ignore-in-parent-frame body { font-size: 18px; color: pink; }';
    document.head.appendChild(themeSheet);

    store = new EmailFrameStylesStore();
  });

  afterEach(() => {
    store._unlistenToStyles();
    coreSheet.remove();
    themeSheet.remove();
  });

  const stylesFor = (mode: string, appTheme = 'ui-dark') => {
    spyOn(AppEnv.config, 'get').andReturn(mode);
    spyOn(AppEnv.themes, 'getActiveTheme').andReturn({ name: appTheme } as any);
    spyOn(AppEnv.themes, 'getConfiguredLightThemeName').andReturn('ui-light');
    store._findStyles();
    return store.styles();
  };

  it('preserves theme typography and colors in light email rendering', () => {
    const { themeStyles, renderModeStyles } = stylesFor('light');

    expect(themeStyles).toContain('font-family: test');
    expect(themeStyles).toContain('font-size: 18px; color: pink;');
    expect(renderModeStyles).not.toContain('color:');
    expect(renderModeStyles).toContain('body { filter: none !important;');
    expect(renderModeStyles).toContain('img { filter: none !important; }');
  });

  it('uses one controlled inversion layer for dark email rendering', () => {
    const { themeStyles, renderModeStyles } = stylesFor('dark');

    expect(themeStyles).toContain('font-size: 18px; color: pink;');
    // Inversion needs a known input, otherwise a transparent email using the theme's light
    // text would invert to dark-on-dark. Nido picks the inverse of the reader's colors.
    expect(renderModeStyles).toContain(
      '#inbox-html-wrapper, #inbox-html-wrapper.has-background { color: #131313; background: #ebebeb; }'
    );
    expect(renderModeStyles).toContain('body { filter: invert(100%) hue-rotate(180deg)');
    expect(renderModeStyles).toContain('img { filter: invert(100%) hue-rotate(180deg)');
  });

  it('never inverts email over a light app, even in dark email mode', () => {
    const { renderModeStyles } = stylesFor('dark', 'ui-light');

    expect(renderModeStyles).not.toContain('invert(100%)');
    expect(renderModeStyles).toContain('body { filter: none !important;');
  });

  it('treats legacy theme mode as light email rendering', () => {
    const { themeStyles, renderModeStyles } = stylesFor('theme');

    expect(themeStyles).toContain('font-size: 18px; color: pink;');
    expect(renderModeStyles).not.toContain('color:');
    expect(renderModeStyles).toContain('body { filter: none !important;');
  });
});
