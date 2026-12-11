export const createUpdateBanner = ({ invokeMain }) => {
  let root;
  let state = { status: 'idle' };

  const ensure = () => {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'update-banner';
    root.className = 'ub hidden';
    root.innerHTML = `
      <div class="ub-glow" aria-hidden="true"></div>
      <div class="ub-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M12 3v10m0 0 4-4m-4 4-4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 17.5h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="ub-body">
        <p class="ub-kicker">Atualização do sistema</p>
        <p class="ub-title" id="ub-title">Nova atualização disponível</p>
        <p class="ub-text" id="ub-text"></p>
        <div class="ub-progress" id="ub-progress" aria-hidden="true"><i id="ub-bar"></i></div>
        <div class="ub-actions">
          <button type="button" class="ub-btn primary" id="ub-action">Baixar agora</button>
          <button type="button" class="ub-btn ghost" id="ub-dismiss">Depois</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.querySelector('#ub-dismiss').addEventListener('click', hide);
    root.querySelector('#ub-action').addEventListener('click', onAction);
    return root;
  };

  const setProgress = (pct) => {
    const bar = root?.querySelector('#ub-bar');
    const wrap = root?.querySelector('#ub-progress');
    if (!bar || !wrap) return;
    const v = Math.max(0, Math.min(100, Number(pct) || 0));
    wrap.classList.add('show');
    bar.style.width = v + '%';
  };

  const hide = () => {
    if (!root) return;
    root.classList.remove('enter');
    root.classList.add('leave');
    setTimeout(() => { root.classList.add('hidden'); root.classList.remove('leave'); }, 260);
  };

  const show = () => {
    ensure();
    root.classList.remove('hidden', 'leave');
    // restart enter animation
    root.classList.remove('enter');
    void root.offsetWidth;
    root.classList.add('enter');
  };

  const onAction = () => {
    if (state.status === 'downloaded') {
      invokeMain('update:install');
      return;
    }
    if (state.status === 'available' || state.status === 'error') {
      invokeMain('update:download');
      render({ ...state, status: 'downloading', percent: 0 });
    }
  };

  const render = (next) => {
    state = { ...state, ...next };
    ensure();
    const title = root.querySelector('#ub-title');
    const text = root.querySelector('#ub-text');
    const action = root.querySelector('#ub-action');
    const progress = root.querySelector('#ub-progress');
    const dismiss = root.querySelector('#ub-dismiss');
    progress.classList.remove('show');
    action.style.display = '';
    action.disabled = false;
    dismiss.textContent = 'Depois';

    if (state.status === 'available') {
      const v = state.version ? ` ${state.version}` : '';
      title.textContent = `Atualização${v} disponível`;
      text.textContent = 'Uma nova versão do PS5 Interface está pronta para baixar.';
      action.textContent = 'Baixar agora';
      show();
    } else if (state.status === 'downloading') {
      const pct = Math.round(Number(state.percent) || 0);
      title.textContent = 'Baixando atualização';
      text.textContent = `Baixando ${state.version ? 'v' + state.version + ' ' : ''}(${pct}%)`;
      action.style.display = 'none';
      setProgress(pct);
      show();
    } else if (state.status === 'downloaded') {
      title.textContent = 'Atualização pronta';
      text.textContent = `v${state.version || ''} baixada. Reinicie para instalar.`.trim();
      action.textContent = 'Instalar e reiniciar';
      dismiss.textContent = 'Depois';
      progress.classList.add('show');
      setProgress(100);
      show();
    } else if (state.status === 'error') {
      title.textContent = 'Falha na atualização';
      text.textContent = state.message || 'Não foi possível verificar/baixar. Tente de novo.';
      action.textContent = 'Tentar de novo';
      show();
    } else if (state.status === 'not-available' || state.status === 'idle' || state.status === 'dev') {
      hide();
    }
  };

  const handle = (payload) => {
    if (!payload || !payload.status) return;
    if (payload.status === 'checking') return; // silent
    render(payload);
  };

  const checkNow = () => invokeMain('update:check').catch(() => {});

  return { handle, show, hide, checkNow };
};
