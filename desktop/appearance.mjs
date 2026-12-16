// Runs in the Codex renderer. Decorates the native controls in place.
export function installAppearance(view, css, limit, mountComposer, createProgram, preview, powerSliderCss, i18n, composerEffects = {}, onHomeStudioChange) {
  const tr = (k, fallback, params) => (i18n ? i18n.t(k, params) : fallback);
  const key = 'codex-powertools.appearance.v1';
  const effects = new Map(Object.entries(composerEffects).filter(([, mount]) => typeof mount === 'function'));
  const firstEffect = effects.keys().next().value;
  const defaults = { composer:true, composerEffectEnabled:false, composerEffect:firstEffect, buddySize:100, sidebar:true, powerSlider:true, composerPalette:'colorful', sidebarPalette:'sync',
    composerSpeed:100, sidebarSpeed:100, sidebarStyle:'sweep', custom:['#3488ff','#46c5d8','#a48bfa'] };
  const palettes = {
    accent:['Codex', ['#367ff5','#91c3ff','#367ff5']],
    gemini:['Gemini',['#4285f4','#9b72cb','#eb4335','#fa8c33','#fabc05','#34a853']],
    aurora:['极光',['#29e09e','#26bdfa','#7561fa','#db70fa']],
    colorful:['炫彩',['#33d170','#2e94f2','#ad57f2','#fa57a3','#fa9e38']],
    neon:['霓虹',['#00d6fa','#4766ff','#d133fa','#fa3394']],
    quota:['额度色',['#0d9488','#34d399','#0d9488']],
    custom:['自定义', defaults.custom]
  };
  let settings;
  function load() {
    let value;
    try { value = JSON.parse(localStorage.getItem(key)); } catch {}
    settings = { ...defaults };
    for (const kind of ['composer','sidebar']) {
      if (typeof value?.[kind] === 'boolean') settings[kind] = value[kind];
      const palette = value?.[kind + 'Palette'];
      if (Object.hasOwn(palettes, palette) || (kind === 'sidebar' && palette === 'sync')) settings[kind+'Palette'] = palette;
      const speed = value?.[kind+'Speed'];
      if (Number.isInteger(speed) && speed >= 25 && speed <= 200) settings[kind+'Speed'] = speed;
    }
    if (Array.isArray(value?.custom) && value.custom.length === 3 && value.custom.every(c => /^#[a-f0-9]{6}$/i.test(c))) settings.custom = value.custom;
    if (['sweep','pulse-inner','pulse-outside'].includes(value?.sidebarStyle)) settings.sidebarStyle = value.sidebarStyle;
    const effect = value?.composerEffect ?? (value?.composerParticles === true ? 'pixels' : undefined);
    if (effects.has(effect)) settings.composerEffect = effect;
    const size = value?.buddySize;
    if (Number.isInteger(size) && size >= 50 && size <= 150 && size % 5 === 0) settings.buddySize = size;
    settings.composerEffectEnabled = typeof value?.composerEffectEnabled === 'boolean'
      ? value.composerEffectEnabled : effects.has(effect);
    if (typeof value?.powerSlider === 'boolean') settings.powerSlider = value.powerSlider;
  }
  load();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css + '\n@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-play-state:paused!important;animation-delay:-1.3s!important}}');
  const decorations = new Map();
  const force = { composer: Boolean(preview?.composer && settings.composer), sidebar: Boolean(preview?.sidebar && settings.sidebar) };
  const effectToggle = view.querySelector('#composer-effect-enabled');
  const buddyOptions = view.querySelector('#composer-buddy-size');
  const buddySize = buddyOptions?.querySelector('input[type=range]');
  const effectChoices = view.querySelectorAll('[data-composer-effect]');
  const effectSample = view.querySelector('#composer-effect-sample');
  const effectSampleSend = view.querySelector('#composer-effect-sample-send');
  let attached = false;
  const sample = kind => view.querySelector('#' + kind + '-sample');
  const frameCss = '[data-cpt-beam-position]{position:relative!important}\n'
    + '[data-cpt-composer-effect-host]{isolation:isolate}\n'
    + '[data-cpt-composer-effect-host] :is([data-composer-leading-controls],[data-composer-trailing-controls]){background-color:transparent!important}\n';
  const rootStyle = document.createElement('style');
  rootStyle.textContent = frameCss + (powerSliderCss || '');
  const viewStyle = document.createElement('style');
  viewStyle.textContent = rootStyle.textContent;
  const probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;color:var(--color-token-focus-border,var(--color-text-info,#367ff5))';
  function colors(name) {
    if (name === 'custom') return settings.custom;
    if (name === 'quota') {
      const used = [limit?.primary, limit?.secondary].filter(w => w && (!w.resetsAt || w.resetsAt * 1000 > Date.now())).map(w => w.used);
      if (!used.length) name = 'accent';
      else if (Math.max(...used) > 80) return ['#dc2626','#f87171','#dc2626'];
      else if (Math.max(...used) > 50) return ['#d97706','#fbbf24','#d97706'];
    }
    if (name === 'accent') return [getComputedStyle(probe).color,'#95c6ff',getComputedStyle(probe).color];
    return palettes[name][1];
  }
  function create(target, kind) {
    const layer = document.createElement('span');
    layer.setAttribute('aria-hidden','true');
    const mountEffect = effects.get(kind);
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;border-radius:inherit;display:block';
    layer.style.zIndex = mountEffect ? '-1' : '3';
    if (mountEffect) {
      // Keep the effect above the composer's own surface and below its text and controls.
      target.setAttribute('data-cpt-composer-effect-host','');
      layer.setAttribute('data-cpt-composer-effect',kind);
      layer.style.overflow = 'clip';
    } else layer.dataset.cptBeam = kind;
    const style = getComputedStyle(target);
    if (kind === 'composer' && style.overflow !== 'visible') layer.style.overflow = 'clip';
    if (style.position === 'static') target.setAttribute('data-cpt-beam-position','');
    target.append(layer);
    const root = layer.attachShadow({ mode:'open' });
    let composer, effect;
    if (kind === 'composer') composer = mountComposer(root, createProgram);
    else if (mountEffect) effect = mountEffect(layer, root);
    else {
      root.adoptedStyleSheets = [sheet];
      const body = document.createElement('span');
      body.className = 'agy-sb-beam-layer';
      for (const [outer, inner] of [['glow','plume'],['border','edge']]) {
        const part = document.createElement('span');
        part.className = 'agy-sb-beam-' + outer;
        part.innerHTML = '<span class="agy-sb-fade"><span class="agy-sb-slide"><span class="agy-sb-' + inner + '"><span class="agy-sb-p1"></span><span class="agy-sb-p2"></span><span class="agy-sb-p3"></span></span></span></span>';
        body.append(part);
      }
      root.append(body);
    }
    return { layer, kind, composer, effect, signature:'' };
  }
  function remove(target, entry) {
    entry.composer?.dispose();
    entry.effect?.dispose();
    entry.layer.remove();
    if (entry.layer.hasAttribute('data-cpt-composer-effect')) target.removeAttribute('data-cpt-composer-effect-host');
    target.removeAttribute('data-cpt-beam-position');
    decorations.delete(target);
  }
  const workingRow = '[data-app-action-sidebar-thread-row]';
  const stop = 'button:is([aria-label="Stop"],[aria-label="停止"],[aria-label="停止生成"],[data-testid="stop-button"])';
  const send = 'button:is([data-testid="send-button"],[aria-label="Send"],[aria-label="发送"],[type="submit"])';
  const primaryAction = 'button:not([data-composer-voice-start]):has(> svg.icon-primary-action)';
  const editor = 'textarea,[contenteditable="true"]';
  const codexEditor = '[data-codex-composer]';
  const sharedEditor = '[data-composer-markdown],.ProseMirror';
  const composerRoot = '[data-codex-composer-root]';
  const chatRoot = '[data-chatgpt-composer]';
  const composerSurface = '[data-composer-surface-variant]';
  const stopAction = 'button.size-token-button-composer.bg-neutral-solid.text-neutral-solid';
  function visibleMatch(root, selector) {
    return [...root.querySelectorAll(selector)].find(input => !input.closest('[inert]') && input.checkVisibility());
  }
  const sliders = new Map();
  const webglGuardKey = Symbol.for('codex-powertools.power-slider-webgl-guard');
  let webglGuarded = false;
  function acquireWebglGuard() {
    if (webglGuarded || typeof HTMLCanvasElement === 'undefined') return;
    let state = globalThis[webglGuardKey];
    if (!state) {
      const original = HTMLCanvasElement.prototype.getContext;
      const wrapped = function (type, attrs) {
        if ((type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')
          && this.closest?.('[data-model-picker-power-slider]')) return null;
        return original.call(this, type, attrs);
      };
      state = { count: 0, original, wrapped };
      globalThis[webglGuardKey] = state;
      HTMLCanvasElement.prototype.getContext = wrapped;
    }
    state.count++;
    webglGuarded = true;
  }
  function releaseWebglGuard() {
    if (!webglGuarded) return;
    webglGuarded = false;
    const state = globalThis[webglGuardKey];
    if (!state) return;
    if (--state.count <= 0) {
      if (HTMLCanvasElement.prototype.getContext === state.wrapped) HTMLCanvasElement.prototype.getContext = state.original;
      delete globalThis[webglGuardKey];
    }
  }
  function syncPowerSliderGuard() {
    if (settings.powerSlider) acquireWebglGuard();
    else releaseWebglGuard();
  }
  const sliderRamps = {
    normal: [
      [[56,189,248], [59,130,246], [79,120,246], [99,102,241]],
      [[67,97,238],  [91,99,245],  [115,91,242], [136,84,240]],
      [[109,74,255], [140,77,245], [178,73,237], [201,75,224]],
      [[139,92,246], [192,70,245], [230,73,184], [244,98,141]]
    ],
    fast: [
      [[34,211,238], [56,189,248], [96,165,250], [129,140,248]],
      [[45,212,191], [56,178,252], [124,116,250],[168,85,247]],
      [[168,85,247], [124,124,250],[96,165,250], [217,70,239]],
      [[224,78,232], [150,117,250],[92,184,255], [244,85,166]]
    ]
  };
  function sampleRamp(ramp, ratio) {
    const pos = Math.max(0, Math.min(1, ratio)) * (ramp.length - 1);
    const lo = Math.floor(pos), hi = Math.ceil(pos), t = pos - lo;
    return ramp[lo].map((c, i) => {
      const n = ramp[hi][i];
      return 'rgb(' + Math.round(c[0] + (n[0] - c[0]) * t) + ' ' +
        Math.round(c[1] + (n[1] - c[1]) * t) + ' ' +
        Math.round(c[2] + (n[2] - c[2]) * t) + ')';
    });
  }
  function readSliderRatio(root, input) {
    const max = Number(input?.getAttribute('aria-valuemax'));
    const now = Number(input?.getAttribute('aria-valuenow'));
    if (Number.isFinite(max) && max > 0 && Number.isFinite(now)) return Math.max(0, Math.min(1, now / max));
    const ticks = root.querySelectorAll('[class^="Tick-"]');
    if (!ticks.length) return root.getAttribute('data-highlighted') === 'true' ? 1 : 0;
    let selected = 0;
    for (const tick of ticks) if (tick.getAttribute('data-selected') === 'true') selected++;
    return Math.max(0, Math.min(1, (Math.max(selected, 1) - 1) / Math.max(ticks.length - 1, 1)));
  }
  const sliderThumbSelector = '[data-model-picker-power-slider] [class^="ThumbScale-"]';
  function syncSliders(includeViewSample = false) {
    syncPowerSliderGuard();
    if (!settings.powerSlider) {
      for (const cleanup of sliders.values()) cleanup();
      sliders.clear();
      return;
    }
    const activeThumbs = new Set(document.querySelectorAll(sliderThumbSelector));
    if (includeViewSample) {
      for (const thumb of view.querySelectorAll(sliderThumbSelector)) activeThumbs.add(thumb);
    }
    for (const [thumb, cleanup] of sliders) {
      if (!activeThumbs.has(thumb)) { cleanup(); sliders.delete(thumb); }
    }
    for (const thumb of activeThumbs) {
      if (sliders.has(thumb)) continue;
      const root = thumb.closest('[data-fast-mode]');
      const range = root?.querySelector('[class^="Track-"] > [class^="Range-"]');
      if (!range) continue;
      const sliderInput = root.querySelector('[role="slider"], [class^="ThumbInput-"]');
      const tickRail = root.querySelector('[class^="TickRail-"]');
      const clip = document.createElement('span');
      const surface = document.createElement('span');
      const particlesA = document.createElement('span');
      const particlesB = document.createElement('span');
      clip.className = 'cpt-power-clip';
      surface.className = 'cpt-power-surface';
      particlesA.className = 'cpt-power-particles cpt-power-particles-a';
      particlesB.className = 'cpt-power-particles cpt-power-particles-b';
      clip.setAttribute('aria-hidden', 'true');
      surface.append(particlesA, particlesB);
      clip.append(surface);

      const halo = document.createElement('div');
      const haloMask = document.createElement('span');
      const haloClip = document.createElement('span');
      const haloSurface = document.createElement('span');
      halo.className = 'cpt-power-halo';
      haloMask.className = 'cpt-power-halo-mask';
      haloClip.className = 'cpt-power-clip';
      haloSurface.className = 'cpt-power-surface';
      halo.setAttribute('aria-hidden', 'true');
      haloClip.append(haloSurface);
      haloMask.append(haloClip);
      halo.append(haloMask);

      root.setAttribute('data-cpt-power-slider', '');
      range.after(clip);
      root.prepend(halo);

      const animA = typeof particlesA.animate === 'function'
        ? particlesA.animate(
            [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(-144px,0,0)' }],
            { duration: 5400, iterations: Infinity, easing: 'linear' }
          )
        : null;
      const animB = typeof particlesB.animate === 'function'
        ? particlesB.animate(
            [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(-196px,0,0)' }],
            { duration: 4600, iterations: Infinity, easing: 'linear' }
          )
        : null;

      // Mirror Codex's animated thumb edge using GPU-only translate3d pairs (zero clip-path repaint).
      // Newer pickers translate the enclosing rail, leaving ThumbScale stationary within it.
      const thumbRail = thumb.closest('[class^="ThumbRail-"]');
      const track = range.parentNode;
      let railGeometry;
      let lastEdge = '';
      const syncEdge = () => {
        let edge = thumb.style.left;
        if (!edge && (thumbRail || thumb.style.transform)) {
          // Motion writes a percentage plus a pixel correction on every drag frame.
          // Resolve this against cached geometry to avoid flushing layout after each write.
          const transform = thumbRail?.style.transform ?? '';
          const translation = /^translateX\((-?[\d.]+)%\)$/.exec(transform)
            ?? /^translateX\(calc\((-?[\d.]+)% ([+-]) ([\d.]+)px\)\)$/.exec(transform);
          const fraction = Number(translation?.[1] ?? 0) / 100;
          const pixels = (translation?.[2] === '-' ? -1 : 1) * Number(translation?.[3] ?? 0);
          if (!railGeometry || !translation) {
            const trackRect = track.getBoundingClientRect();
            const handle = thumb.getBoundingClientRect();
            const center = handle.left + handle.width / 2 - trackRect.left;
            if (trackRect.width > 0) {
              if (translation) {
                const width = thumbRail.getBoundingClientRect().width;
                railGeometry = { width, trackWidth: trackRect.width, base: center - fraction * width - pixels };
              } else {
                edge = 100 * Math.max(0, Math.min(1, center / trackRect.width)) + '%';
              }
            }
          }
          if (translation && railGeometry) {
            const { width, trackWidth, base } = railGeometry;
            edge = 100 * Math.max(0, Math.min(1, (base + fraction * width + pixels) / trackWidth)) + '%';
          }
          if (!translation) railGeometry = undefined;
        }
        if (!edge || edge === lastEdge) return;
        lastEdge = edge;
        const clipTx = 'translate3d(calc(' + edge + ' - 100%),0,0)';
        const surfaceTx = 'translate3d(calc(100% - ' + edge + '),0,0)';
        clip.style.transform = clipTx;
        surface.style.transform = surfaceTx;
        haloClip.style.transform = clipTx;
        haloSurface.style.transform = surfaceTx;
      };

      const reduceMedia = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
      let lastSig = '';
      const syncState = () => {
        const disabled = root.hasAttribute('data-disabled') || root.getAttribute('data-locked') === 'true';
        const fast = root.getAttribute('data-fast-mode') === 'true';
        const highlighted = root.getAttribute('data-highlighted') === 'true';
        const reduced = root.getAttribute('data-reduced-motion') === 'true' || Boolean(reduceMedia?.matches);
        const rawRatio = readSliderRatio(root, sliderInput);
        const ratio = highlighted ? 1 : rawRatio;
        const sig = [disabled, fast, highlighted, reduced, ratio.toFixed(3)].join('|');
        if (sig === lastSig) return;
        lastSig = sig;
        const stops = sampleRamp(fast ? sliderRamps.fast : sliderRamps.normal, ratio);
        for (let i = 0; i < 4; ++i) root.style.setProperty('--cpt-power-c' + i, stops[i]);
        const p1 = Math.min(1, 0.42 + ratio * 0.56 + (fast ? 0.14 : 0));
        const p2 = Math.min(1, 0.20 + ratio * 0.76 + (fast ? 0.18 : 0));
        const haloAlpha = fast
          ? 0.38 + ratio * 0.44
          : highlighted ? 0.52 : Math.max(0, (ratio - 0.15) * 0.42);
        root.style.setProperty('--cpt-power-p1-opacity', p1.toFixed(2));
        root.style.setProperty('--cpt-power-p2-opacity', p2.toFixed(2));
        root.style.setProperty('--cpt-power-halo-opacity', haloAlpha.toFixed(2));
        const rate = (0.35 + Math.pow(ratio, 1.35) * 2.15 + (highlighted ? 0.35 : 0)) * (fast ? 1.65 : 1);
        for (const anim of [animA, animB]) {
          if (!anim) continue;
          if (disabled || reduced) {
            if (anim.playState === 'running') anim.pause();
          } else {
            if (typeof anim.updatePlaybackRate === 'function') anim.updatePlaybackRate(rate);
            else anim.playbackRate = rate;
            if (anim.playState !== 'running') anim.play();
          }
        }
      };

      syncEdge();
      syncState();
      const resetGeometry = () => {
        railGeometry = undefined;
        syncEdge();
      };
      const thumbObserver = new MutationObserver(records => {
        if (records.some(record => record.target === thumb)) railGeometry = undefined;
        syncEdge();
      });
      const positionOptions = { attributes: true, attributeFilter: ['style'] };
      thumbObserver.observe(thumb, positionOptions);
      if (thumbRail) thumbObserver.observe(thumbRail, positionOptions);
      const trackObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(resetGeometry) : null;
      trackObserver?.observe(track);
      if (thumbRail) trackObserver?.observe(thumbRail);
      const stateObserver = new MutationObserver(syncState);
      stateObserver.observe(root, { attributes: true, attributeFilter: ['data-fast-mode', 'data-highlighted', 'data-disabled', 'data-locked', 'data-reduced-motion'] });
      if (sliderInput) stateObserver.observe(sliderInput, { attributes: true, attributeFilter: ['aria-valuenow', 'aria-valuemax'] });
      else if (tickRail) stateObserver.observe(tickRail, { subtree: true, attributes: true, attributeFilter: ['data-selected'] });
      reduceMedia?.addEventListener?.('change', syncState);

      sliders.set(thumb, () => {
        thumbObserver.disconnect();
        trackObserver?.disconnect();
        stateObserver.disconnect();
        reduceMedia?.removeEventListener?.('change', syncState);
        animA?.cancel();
        animB?.cancel();
        clip.remove();
        halo.remove();
        root.removeAttribute('data-cpt-power-slider');
        for (const prop of ['--cpt-power-c0','--cpt-power-c1','--cpt-power-c2','--cpt-power-c3',
          '--cpt-power-p1-opacity','--cpt-power-p2-opacity','--cpt-power-halo-opacity']) {
          root.style.removeProperty(prop);
        }
      });
    }
  }
  function sync() {
    if (!attached) return;
    const settingsVisible = view.host.isConnected && !view.querySelector('#settings').hidden;
    syncSliders(settingsVisible);
    const wanted = new Map();
    const rows = [...document.querySelectorAll(workingRow)];
    // Codex uses role=status on the working spinner. Other row indicators use role=img or plain text.
    const running = rows.filter(row => row.querySelector('[role="status"][aria-label]'));
    const active = running.some(row => row.getAttribute('data-app-action-sidebar-thread-active') === 'true');
    const effectButtons = new Map();
    const selectedEffect = settings.composerEffect;
    const idleEffectEnabled = settings.composerEffectEnabled && effects.has(selectedEffect);
    const roots = [...document.querySelectorAll(composerRoot), ...document.querySelectorAll(chatRoot)];
    // Shared composer layouts can render without the Codex-specific wrapper.
    for (const surface of document.querySelectorAll(composerSurface)) {
      if (!surface.closest(composerRoot) && !surface.closest(chatRoot) && !surface.parentElement?.closest(composerSurface)) roots.push(surface);
    }
    for (const root of roots) {
      const chat = root.matches(chatRoot);
      const working = Boolean(visibleMatch(root, stop) || visibleMatch(root, stopAction)) ||
        (!chat && active && root.matches(composerRoot) && root.dataset.composerPlacement !== 'home');
      const beam = settings.composer && (working || force.composer);
      if (!beam && (!idleEffectEnabled || working)) continue;
      // Layout transitions can leave a hidden surface before the live editor.
      const nativeInput = visibleMatch(root, codexEditor) ?? visibleMatch(root, sharedEditor);
      const input = nativeInput ?? visibleMatch(root, editor);
      if (!input) continue;
      const surface = input.closest(composerSurface);
      const frame = surface && getComputedStyle(surface).borderRadius !== '0px' ? surface :
        input.closest('[data-composer-body]') || input.closest('[data-composer-input]') || root;
      if (beam) wanted.set(frame,'composer');
      else if (nativeInput || chat) {
        wanted.set(frame,selectedEffect);
        effectButtons.set(frame,visibleMatch(root, send) ?? visibleMatch(root, primaryAction) ?? null);
      }
    }
    if (settings.sidebar) {
      for (const row of running) wanted.set(row,'sidebar');
      if (force.sidebar && !running.length && rows.length) wanted.set(rows.find(r => r.getAttribute('data-app-action-sidebar-thread-active') === 'true') || rows[0],'sidebar');
    }
    if (settingsVisible) {
      const beamSample = sample('composer');
      if (mountComposer && beamSample?.checkVisibility()) wanted.set(beamSample,'composer');
      const sidebarSample = sample('sidebar');
      if (settings.sidebar && sidebarSample?.checkVisibility()) wanted.set(sidebarSample,'sidebar');
      if (effects.has(selectedEffect) && effectSample?.checkVisibility()) {
        wanted.set(effectSample,selectedEffect);
        effectButtons.set(effectSample,effectSampleSend);
      }
    }
    for (const [target, entry] of decorations) {
      if (wanted.get(target) !== entry.kind || entry.layer.parentNode !== target) remove(target, entry);
    }
    if (!wanted.size) return;
    const dark = document.documentElement.classList.contains('dark') || getComputedStyle(probe).colorScheme === 'dark';
    for (const [target, kind] of wanted) {
      const entry = decorations.get(target) || create(target,kind);
      decorations.set(target,entry);
      if (entry.effect) {
        entry.effect.update(effectButtons.get(target),dark,settings.buddySize);
        continue;
      }
      const palette = settings[kind+'Palette'] === 'sync' ? settings.composerPalette : settings[kind+'Palette'];
      const stops = colors(palette), speed = settings[kind+'Speed'] / 100;
      const signature = [palette, stops, speed, settings.sidebarStyle, dark].join('|');
      if (entry.signature === signature) continue;
      entry.signature = signature;
      if (entry.composer) entry.composer.update(stops,speed,dark);
      else {
        const layer = entry.layer;
        layer.dataset.style = settings.sidebarStyle;
        layer.dataset.palette = palette;
        layer.toggleAttribute('data-dark',dark);
        layer.style.setProperty('--agy-sb-beam-speed',speed);
        for (let i = 0; i < 6; ++i) {
          const pos = i * (stops.length - 1) / 5, lo = Math.floor(pos), hi = Math.ceil(pos);
          layer.style.setProperty('--agy-stop-'+i, lo === hi ? stops[lo] :
            'color-mix(in srgb,' + stops[lo] + ' ' + Math.round((hi-pos)*100) + '%,' + stops[hi] + ')');
        }
      }
    }
  }
  let refreshPowerSampleLabel = () => {};
  function paint() {
    for (const kind of ['composer','sidebar']) {
      const group = view.querySelector('#' + kind + '-options');
      group.querySelector('input[type=checkbox]').checked = settings[kind];
      group.querySelector('fieldset').disabled = !settings[kind];
      for (const button of group.querySelectorAll('[data-palette]')) {
        const name = button.dataset.palette;
        const fallbackLabel = name === 'sync' ? '跟随输入框' : (palettes[name]?.[0] ?? name);
        button.textContent = tr('settings.palette.' + name, fallbackLabel);
        button.setAttribute('aria-pressed', name === settings[kind+'Palette']);
        button.style.setProperty('--swatch','linear-gradient(125deg,' + colors(name === 'sync' ? settings.composerPalette : name).join(',') + ')');
      }
      const editor = group.querySelector('.custom-colors');
      editor.hidden = settings[kind+'Palette'] !== 'custom';
      [...editor.querySelectorAll('input')].forEach((input,i) => {
        input.value = settings.custom[i];
        input.setAttribute('aria-label', tr('settings.appearance.colorStopAria', '色标 ' + (i+1), { index: i + 1 }));
      });
      const speed = settings[kind+'Speed'];
      group.querySelector('input[type=range]').value = speed;
      group.querySelector('output').textContent = (Math.round(speed / 10) / 10).toFixed(1) + '×';
      const preview = group.querySelector('.try');
      preview.textContent = force[kind]
        ? tr('settings.appearance.previewStop', '停止预览')
        : tr('settings.appearance.previewStart', '在工作区预览');
      preview.setAttribute('aria-pressed', force[kind]);
    }
    if (effectToggle) {
      effectToggle.checked = settings.composerEffectEnabled;
      effectToggle.disabled = !firstEffect;
    }
    for (const choice of effectChoices) choice.setAttribute('aria-pressed', choice.dataset.composerEffect === settings.composerEffect);
    if (buddySize) {
      buddyOptions.hidden = settings.composerEffect !== 'buddy';
      buddySize.value = settings.buddySize;
      buddySize.setAttribute('aria-valuetext', settings.buddySize + '%');
      buddyOptions.querySelector('output').textContent = settings.buddySize + '%';
      // Reserve room above the sample for the tallest jump.
      buddyOptions.style.marginBottom = (67.2 * settings.buddySize / 100) + 'px';
    }
    const hint = effectSample?.querySelector('[data-i18n]');
    if (hint) {
      hint.textContent = settings.composerEffect === 'buddy'
        ? tr('settings.composerEffect.buddyHint', '终端仔要发车啦！等它下车，把鼠标凑近试试。')
        : tr('settings.composerEffect.previewHint', '移动鼠标试试，再悬停到发送按钮上。');
    }
    const powerSliderSwitch = view.querySelector('#power-slider-options')?.querySelector('input[type=checkbox]');
    if (powerSliderSwitch) powerSliderSwitch.checked = settings.powerSlider;
    view.querySelector('#sidebar-style').value = settings.sidebarStyle;
    refreshPowerSampleLabel();
    sync();
  }
  function showStorageError() {
    view.querySelector('#settings-status').textContent = tr('settings.appearance.storageFailed', '当前窗口无法保存设置，已临时应用。');
  }
  // Keep Home Studio independent of the appearance schema and effect previews.
  const homeKey = 'codex-powertools.home-studio.v1';
  const homeToggle = view.querySelector('#home-studio-enabled');
  function loadHomeStudio() {
    if (!homeToggle) return;
    try { homeToggle.checked = localStorage.getItem(homeKey) === 'true'; }
    catch { homeToggle.checked = false; }
  }
  loadHomeStudio();
  if (homeToggle) homeToggle.onchange = () => {
    try { localStorage.setItem(homeKey, String(homeToggle.checked)); }
    catch { showStorageError(); }
    onHomeStudioChange?.();
  };
  let storageAvailable = true;
  function save(prop, value) {
    if (storageAvailable) load();
    settings[prop] = value;
    if (value === false && Object.hasOwn(force, prop)) force[prop] = false;
    try { localStorage.setItem(key,JSON.stringify(settings)); }
    catch {
      storageAvailable = false;
      showStorageError();
    }
    paint();
  }
  if (buddySize) buddySize.oninput = e => save('buddySize', Number(e.target.value));
  if (effectToggle) effectToggle.onchange = e => save('composerEffectEnabled', e.target.checked);
  for (const choice of effectChoices) {
    const kind = choice.dataset.composerEffect;
    choice.disabled = !effects.has(kind);
    if (!choice.disabled) choice.onclick = () => save('composerEffect', kind);
  }
  for (const kind of ['composer','sidebar']) {
    const group = view.querySelector('#' + kind + '-options');
    group.querySelector('input[type=checkbox]').onchange = e => save(kind, e.target.checked);
    group.querySelector('input[type=range]').oninput = e => save(kind+'Speed',Number(e.target.value));
    group.querySelector('.try').onclick = () => { force[kind] = !force[kind]; paint(); };
    const choices = kind === 'sidebar' ? { sync:['跟随输入框',palettes.accent[1]], ...palettes } : palettes;
    const editor = group.querySelector('.custom-colors');
    for (const [index,color] of settings.custom.entries()) {
      const input = document.createElement('input');
      input.type = 'color';
      input.value = color;
      input.setAttribute('aria-label', tr('settings.appearance.colorStopAria', '色标 ' + (index+1), { index: index + 1 }));
      input.oninput = () => save('custom',settings.custom.map((v,i) => i === index ? input.value : v));
      editor.append(input);
    }
    for (const [name,[label]] of Object.entries(choices)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.palette = name;
      button.textContent = tr('settings.palette.' + name, label);
      button.onclick = () => save(kind+'Palette',name);
      group.querySelector('.palettes').append(button);
    }
  }
  let sampleAnimFrame = 0;
  function cancelSampleAnim() {
    if (sampleAnimFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(sampleAnimFrame);
    sampleAnimFrame = 0;
  }
  const powerSliderGroup = view.querySelector('#power-slider-options');
  const powerSliderSwitch = powerSliderGroup?.querySelector('input[type=checkbox]');
  if (powerSliderSwitch) powerSliderSwitch.onchange = e => save('powerSlider', e.target.checked);
  const powerSliderSample = view.querySelector('#power-slider-sample');
  if (powerSliderSample) {
    const sampleRoot = powerSliderSample.querySelector('[data-fast-mode]');
    const sampleTrack = sampleRoot?.querySelector('[class^="Track-"]');
    const sampleRange = sampleRoot?.querySelector('[class^="Track-"] > [class^="Range-"]');
    const sampleThumb = sampleRoot?.querySelector('[class^="VisualThumbRail-"] > [class^="ThumbScale-"]');
    const sampleInput = sampleRoot?.querySelector('[role="slider"], [class^="ThumbInput-"]');
    const sampleTicks = sampleRoot ? [...sampleRoot.querySelectorAll('[class^="Tick-"]')] : [];
    const tierButtons = powerSliderGroup ? [...powerSliderGroup.querySelectorAll('[data-power-tier]')] : [];
    const fastBtn = powerSliderGroup?.querySelector('#power-slider-fast');
    if (sampleRoot && sampleTrack && sampleRange && sampleThumb && sampleInput) {
      const fallbackTierLabels = ['低', '中', '高', '超高'];
      const tierLabel = idx => tr('settings.powerSlider.tier' + idx, fallbackTierLabels[idx] ?? String(idx));
      const maxTier = fallbackTierLabels.length - 1;
      let currentTier = Number(sampleInput.getAttribute('aria-valuenow'));
      if (!Number.isInteger(currentTier) || currentTier < 0 || currentTier > maxTier) currentTier = 2;
      let visualRatio = currentTier / maxTier;
      let dragging = false;
      let dragPointerId = null;

      const edgeFor = ratio => {
        const clamped = Math.max(0, Math.min(1, ratio));
        const pct = +(clamped * 100).toFixed(3);
        const px = +(13 - 26 * clamped).toFixed(2);
        return 'calc(' + pct + '% ' + (px >= 0 ? '+ ' + px : '- ' + Math.abs(px)) + 'px)';
      };
      const applyVisual = ratio => {
        visualRatio = Math.max(0, Math.min(1, ratio));
        const edge = edgeFor(visualRatio);
        sampleThumb.style.left = edge;
        sampleRange.style.width = edge;
      };
      const applyTier = tier => {
        currentTier = Math.max(0, Math.min(maxTier, Math.round(tier)));
        sampleInput.setAttribute('aria-valuenow', String(currentTier));
        sampleInput.setAttribute('aria-valuetext', tierLabel(currentTier));
        sampleRoot.setAttribute('data-highlighted', String(currentTier === maxTier));
        sampleTicks.forEach((tick, i) => tick.setAttribute('data-selected', String(i <= currentTier)));
        tierButtons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(i === currentTier)));
      };
      refreshPowerSampleLabel = () => {
        sampleInput.setAttribute('aria-valuetext', tierLabel(currentTier));
      };
      const animateTo = targetRatio => {
        cancelSampleAnim();
        const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced || typeof requestAnimationFrame !== 'function' || typeof performance === 'undefined') {
          applyVisual(targetRatio);
          return;
        }
        const from = visualRatio;
        if (Math.abs(targetRatio - from) < 0.001) { applyVisual(targetRatio); return; }
        const start = performance.now();
        const duration = 140;
        const step = now => {
          const p = Math.min(1, (now - start) / duration);
          const eased = 1 - Math.pow(1 - p, 3);
          applyVisual(from + (targetRatio - from) * eased);
          if (p < 1) sampleAnimFrame = requestAnimationFrame(step);
          else sampleAnimFrame = 0;
        };
        sampleAnimFrame = requestAnimationFrame(step);
      };
      const selectTier = (tier, animate = false) => {
        applyTier(tier);
        const target = currentTier / maxTier;
        if (animate) animateTo(target);
        else { cancelSampleAnim(); applyVisual(target); }
      };
      const ratioFromEvent = e => {
        const rect = sampleTrack.getBoundingClientRect();
        const span = Math.max(rect.width - 26, 1);
        return Math.max(0, Math.min(1, (e.clientX - rect.left - 13) / span));
      };

      selectTier(currentTier, false);

      sampleRoot.onpointerdown = e => {
        if (e.button !== undefined && e.button !== 0) return;
        cancelSampleAnim();
        dragging = true;
        dragPointerId = e.pointerId;
        sampleRoot.setAttribute('data-dragging', 'true');
        sampleRoot.setPointerCapture?.(e.pointerId);
        sampleInput.focus?.();
        const ratio = ratioFromEvent(e);
        applyVisual(ratio);
        applyTier(ratio * maxTier);
      };
      sampleRoot.onpointermove = e => {
        if (!dragging || (dragPointerId !== null && e.pointerId !== dragPointerId)) return;
        const ratio = ratioFromEvent(e);
        applyVisual(ratio);
        applyTier(ratio * maxTier);
      };
      const finishDrag = e => {
        if (!dragging || (dragPointerId !== null && e.pointerId !== dragPointerId)) return;
        dragging = false;
        sampleRoot.setAttribute('data-dragging', 'false');
        sampleRoot.releasePointerCapture?.(dragPointerId);
        dragPointerId = null;
        animateTo(currentTier / maxTier);
      };
      sampleRoot.onpointerup = finishDrag;
      sampleRoot.onpointercancel = finishDrag;

      sampleInput.onkeydown = e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); selectTier(currentTier - 1, true); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); selectTier(currentTier + 1, true); }
        else if (e.key === 'Home') { e.preventDefault(); selectTier(0, true); }
        else if (e.key === 'End') { e.preventDefault(); selectTier(maxTier, true); }
      };
      tierButtons.forEach((btn, i) => {
        btn.onclick = () => selectTier(i, true);
      });
      if (fastBtn) {
        fastBtn.onclick = () => {
          const next = sampleRoot.getAttribute('data-fast-mode') !== 'true';
          sampleRoot.setAttribute('data-fast-mode', String(next));
          fastBtn.setAttribute('aria-pressed', String(next));
        };
      }
    }
  }
  view.querySelector('#sidebar-style').onchange = e => save('sidebarStyle',e.target.value);
  const storage = e => {
    if (e.key === key || e.key === null) { load(); paint(); }
    if (e.key === homeKey || e.key === null) { loadHomeStudio(); onHomeStudioChange?.(); }
  };
  function dispose() {
    cancelSampleAnim();
    if (homeToggle) homeToggle.onchange = null;
    window.removeEventListener('storage',storage);
    releaseWebglGuard();
    for (const [target, entry] of decorations) remove(target,entry);
    for (const cleanup of sliders.values()) cleanup();
    sliders.clear();
    rootStyle.remove();
    viewStyle.remove();
    probe.remove();
  }
  function attach() {
    syncPowerSliderGuard();
    document.head.append(rootStyle);
    view.append(viewStyle);
    document.body.append(probe);
    try { paint(); } catch (err) { dispose(); throw err; }
    window.addEventListener('storage',storage);
    attached = true;
  }
  return {
    attach, sync, repaint: paint, dispose, previewState: () => ({ ...force }),
    get homeStudioEnabled() { return homeToggle?.checked ?? false; },
    setQuota(next) { limit = next; sync(); }
  };
}
