/**
 * ======================================================================
 * AEGISBOT PHOENIX — DESKTOP AI COMMAND CENTER CLIENT (v0.11.0)
 * On-Device Computer-Use AI Agent
 * Genuine Windows Automation & Chromium Browser Control
 * ======================================================================
 */

(function () {
  'use strict';

  // State Management
  const state = {
    mode: 'connected', // 'connected' (real Windows) | 'sandbox' (simulation)
    activeView: 'workspace',
    activeWorkflowId: null,
    isVoiceRecording: false,
    emergencyStopActive: false,
    activeTasks: [],
    history: [],
    settings: {
      defaultBrowser: 'auto',
      planner: 'deterministic',
      voiceFeedback: true,
      requireApproval: true,
      theme: 'dark'
    }
  };

  // DOM Elements
  const el = {
    // Header
    pillCore: document.getElementById('pillCore'),
    coreDot: document.getElementById('coreDot'),
    coreStatusText: document.getElementById('coreStatusText'),
    pillCompanion: document.getElementById('pillCompanion'),
    compDot: document.getElementById('compDot'),
    compStatusText: document.getElementById('compStatusText'),
    pillActiveWin: document.getElementById('pillActiveWin'),
    activeWinDot: document.getElementById('activeWinDot'),
    activeWinText: document.getElementById('activeWinText'),
    modeBadge: document.getElementById('modeBadge'),
    modeBadgeText: document.getElementById('modeBadgeText'),
    btnHeaderStop: document.getElementById('btnHeaderStop'),
    btnToggleSandboxMode: document.getElementById('btnToggleSandboxMode'),
    sandboxIcon: document.getElementById('sandboxIcon'),
    sandboxLabel: document.getElementById('sandboxLabel'),

    // Sidebar
    appSidebar: document.getElementById('appSidebar'),
    btnToggleSidebar: document.getElementById('btnToggleSidebar'),
    collapseIcon: document.getElementById('collapseIcon'),
    navItems: document.querySelectorAll('.nav-item'),
    badgeActiveTasks: document.getElementById('badgeActiveTasks'),
    badgeHistoryCount: document.getElementById('badgeHistoryCount'),

    // Center Workspace & Views
    appViews: document.querySelectorAll('.app-view'),
    taskStream: document.getElementById('taskStream'),
    welcomeCard: document.getElementById('welcomeCard'),
    taskCardsContainer: document.getElementById('taskCardsContainer'),

    // Command Dock
    cmdInput: document.getElementById('cmdInput'),
    btnExecute: document.getElementById('btnExecute'),
    btnVoice: document.getElementById('btnVoice'),
    voiceIcon: document.getElementById('voiceIcon'),
    btnDockStop: document.getElementById('btnDockStop'),
    dockModeTag: document.getElementById('dockModeTag'),
    dockVoiceStatus: document.getElementById('dockVoiceStatus'),
    dockExecutingStatus: document.getElementById('dockExecutingStatus'),

    // Inspector
    appInspector: document.getElementById('appInspector'),
    btnToggleInspector: document.getElementById('btnToggleInspector'),
    btnRefreshPerception: document.getElementById('btnRefreshPerception'),
    inspWinTitle: document.getElementById('inspWinTitle'),
    inspWinProc: document.getElementById('inspWinProc'),
    inspWinHwnd: document.getElementById('inspWinHwnd'),
    inspWinRect: document.getElementById('inspWinRect'),
    inspControlCount: document.getElementById('inspControlCount'),
    inspControlsList: document.getElementById('inspControlsList'),
    inspStopState: document.getElementById('inspStopState'),
    eventLogBox: document.getElementById('eventLogBox'),

    // Auxiliary Views
    historyTasksBody: document.getElementById('historyTasksBody'),
    btnClearHistory: document.getElementById('btnClearHistory'),
    auditLedgerBody: document.getElementById('auditLedgerBody'),
    btnNewWorkflow: document.getElementById('btnNewWorkflow'),

    // Status bar
    sbCompanionDot: document.getElementById('sbCompanionDot'),
    sbBrowserDot: document.getElementById('sbBrowserDot'),
    sbTaskState: document.getElementById('sbTaskState')
  };

  // Base API URL
  const API_BASE = 'http://127.0.0.1:8000';

  // Every /desktop request needs the session token printed by the server at startup.
  function desktopFetch(url, options = {}) {
    const headers = { ...(options.headers || {}), 'X-Aegis-Token': sessionStorage.getItem('aegis_token') || '' };
    return fetch(url, { ...options, headers });
  }

  /* ======================================================================
     INITIALIZATION
     ====================================================================== */
  function init() {
    loadLocalSettings();
    loadLocalHistory();
    setupNavigation();
    setupCommandDock();
    setupInspectorToggles();
    setupPresets();
    setupWorkflows();
    setupSpeechRecognition();

    // Start background telemetry polling
    checkAgentStatus();
    setInterval(checkAgentStatus, 3500);

    logEvent('AegisBot Command Center initialized (v0.11.0 Phoenix).');
  }

  /* ======================================================================
     NAVIGATION & VIEW SWITCHING
     ====================================================================== */
  function setupNavigation() {
    el.navItems.forEach(item => {
      item.addEventListener('click', () => {
        const viewName = item.dataset.view;
        switchView(viewName);
      });
    });

    el.btnToggleSidebar?.addEventListener('click', () => {
      el.appSidebar.classList.toggle('collapsed');
      const isCollapsed = el.appSidebar.classList.contains('collapsed');
      el.collapseIcon.textContent = isCollapsed ? '▶' : '◀';
      localStorage.setItem('aegis_sidebar_collapsed', isCollapsed ? '1' : '0');
    });

    if (localStorage.getItem('aegis_sidebar_collapsed') === '1') {
      el.appSidebar.classList.add('collapsed');
      if (el.collapseIcon) el.collapseIcon.textContent = '▶';
    }
  }

  function switchView(viewName) {
    state.activeView = viewName;
    el.navItems.forEach(i => {
      i.classList.toggle('active', i.dataset.view === viewName);
    });

    el.appViews.forEach(v => {
      v.classList.remove('active');
    });

    const targetView = document.getElementById(`view${capitalize(viewName)}`);
    if (targetView) {
      targetView.classList.add('active');
    }

    if (viewName === 'history') {
      renderHistoryView();
    } else if (viewName === 'security') {
      renderSecurityAuditView();
    }
  }

  function setupInspectorToggles() {
    function toggleInspector() {
      el.appInspector.classList.toggle('collapsed');
      const isCollapsed = el.appInspector.classList.contains('collapsed');
      if (el.btnToggleInspector) el.btnToggleInspector.textContent = isCollapsed ? '◀' : '▶';
    }

    el.btnToggleInspector?.addEventListener('click', toggleInspector);
    document.getElementById('btnToggleInspectorHeader')?.addEventListener('click', toggleInspector);

    el.btnRefreshPerception?.addEventListener('click', () => {
      refreshPerceptionTree();
    });

    el.btnToggleSandboxMode?.addEventListener('click', () => {
      toggleSandboxMode();
    });

    el.btnHeaderStop?.addEventListener('click', triggerEmergencyStop);
    el.btnDockStop?.addEventListener('click', triggerEmergencyStop);
  }

  function toggleSandboxMode() {
    if (state.mode === 'connected') {
      state.mode = 'sandbox';
      el.modeBadge.style.background = 'rgba(245, 158, 11, 0.15)';
      el.modeBadge.style.borderColor = 'rgba(245, 158, 11, 0.4)';
      el.modeBadge.style.color = '#fbbf24';
      el.modeBadgeText.textContent = 'Public Sandbox Simulation';
      el.dockModeTag.textContent = '● Sandbox Mode (Synthetic Simulation)';
      el.sandboxLabel.textContent = 'Live Agent';
      logEvent('Switched to Public Sandbox Simulation Mode.');
    } else {
      state.mode = 'connected';
      el.modeBadge.style.background = 'rgba(16, 185, 129, 0.12)';
      el.modeBadge.style.borderColor = 'rgba(16, 185, 129, 0.35)';
      el.modeBadge.style.color = '#34d399';
      el.modeBadgeText.textContent = 'Genuine Windows Agent';
      el.dockModeTag.textContent = '● Connected Agent Mode (Windows Host)';
      el.sandboxLabel.textContent = 'Sandbox Mode';
      logEvent('Switched to Genuine Windows Agent Connected Mode.');
    }
  }

  /* ======================================================================
     COMMAND DOCK & TASK DISPATCH
     ====================================================================== */
  function setupCommandDock() {
    el.cmdInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submitCommand();
      }
    });

    el.btnExecute?.addEventListener('click', () => {
      submitCommand();
    });
  }

  function setupPresets() {
    document.querySelectorAll('.quick-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const cmd = chip.dataset.cmd;
        if (cmd && el.cmdInput) {
          el.cmdInput.value = cmd;
          submitCommand();
        }
      });
    });
  }

  function setupWorkflows() {
    document.querySelectorAll('.btn-run-wf').forEach(btn => {
      btn.addEventListener('click', () => {
        const cmd = btn.dataset.cmd;
        if (cmd) {
          switchView('workspace');
          if (el.cmdInput) el.cmdInput.value = cmd;
          submitCommand();
        }
      });
    });

    el.btnNewWorkflow?.addEventListener('click', () => {
      const name = prompt('Enter a title for this saved workflow:');
      if (name && el.cmdInput?.value) {
        alert(`Workflow "${name}" saved to local library.`);
      }
    });
  }

  async function submitCommand() {
    const rawCmd = el.cmdInput?.value?.trim();
    if (!rawCmd) return;

    el.cmdInput.value = '';
    el.welcomeCard.style.display = 'none';

    if (state.mode === 'sandbox') {
      executeSandboxSimulation(rawCmd);
      return;
    }

    await executeRealTask(rawCmd);
  }

  /* ======================================================================
     REAL TASK EXECUTION (GENUINE WINDOWS AGENT)
     ====================================================================== */
  async function executeRealTask(command) {
    const taskId = `task_${Date.now()}`;
    const cardEl = createTaskCard(taskId, command);
    el.taskCardsContainer.prepend(cardEl);

    updateTaskStatus(taskId, 'running', 'Interpreting intent and planning execution...');
    setDockExecuting(true);
    logEvent(`Task [${taskId}] started: "${command}"`);

    try {
      // 1. Get structured plan
      const planResp = await desktopFetch(`${API_BASE}/desktop/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: command })
      });

      if (!planResp.ok) {
        throw new Error(`Planner returned HTTP ${planResp.status}`);
      }

      const planData = await planResp.json();
      renderTaskPlan(taskId, planData);

      // 2. Start execution
      const execResp = await desktopFetch(`${API_BASE}/desktop/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: command })
      });

      if (!execResp.ok) {
        const errJson = await execResp.json().catch(() => ({}));
        throw new Error(errJson.detail || `Execution failed with HTTP ${execResp.status}`);
      }

      const execResult = await execResp.json();
      handleTaskExecutionResult(taskId, execResult);

    } catch (err) {
      console.error('Task execution error:', err);
      updateTaskStatus(taskId, 'failed', err.message);
      addStepToCard(taskId, '❌', 'Execution Error', err.message, 'FAILED');
      logEvent(`Task [${taskId}] failed: ${err.message}`);
    } finally {
      setDockExecuting(false);
      setTimeout(checkAgentStatus, 1000);
      setTimeout(refreshPerceptionTree, 1500);
    }
  }

  function handleTaskExecutionResult(taskId, res) {
    state.activeWorkflowId = res.workflow_id;

    if (res.status === 'AWAITING_APPROVAL') {
      updateTaskStatus(taskId, 'awaiting', 'Awaiting User Authorization');
      renderApprovalGate(taskId, res);
      logEvent(`Task [${taskId}] paused: Human verification required.`);
      return;
    }

    if (res.status === 'COMPLETED') {
      updateTaskStatus(taskId, 'completed', 'Completed on Windows Host');
      renderCompletedSteps(taskId, res.step_results || []);
      
      if (res.activity_receipt) {
        renderActivityReceipt(taskId, res.activity_receipt);
        saveTaskToHistory({
          id: taskId,
          command: res.command,
          status: 'COMPLETED',
          timestamp: new Date().toLocaleTimeString(),
          receipt: res.activity_receipt
        });
      }

      logEvent(`Task [${taskId}] verified and completed on Windows computer.`);
      
      // Voice feedback if enabled
      if (state.settings.voiceFeedback) {
        speakFeedback(`Action completed successfully.`);
      }
    } else if (res.status === 'ABORTED' || res.status === 'FAILED') {
      updateTaskStatus(taskId, 'failed', res.status);
      renderCompletedSteps(taskId, res.step_results || []);
      logEvent(`Task [${taskId}] ended with status: ${res.status}`);
    }
  }

  async function advanceWorkflowApproval(taskId, workflowId, isApproved) {
    setDockExecuting(true);
    try {
      const resp = await desktopFetch(`${API_BASE}/desktop/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow_id: workflowId, approved: isApproved })
      });

      if (!resp.ok) {
        throw new Error(`Approval dispatch returned HTTP ${resp.status}`);
      }

      const res = await resp.json();
      // Remove approval card
      const gateBox = document.getElementById(`gate_${taskId}`);
      if (gateBox) gateBox.remove();

      handleTaskExecutionResult(taskId, res);
    } catch (err) {
      alert(`Approval error: ${err.message}`);
    } finally {
      setDockExecuting(false);
      setTimeout(checkAgentStatus, 1000);
    }
  }

  /* ======================================================================
     TASK CARD RENDERING
     ====================================================================== */
  function createTaskCard(taskId, command) {
    const card = document.createElement('div');
    card.className = 'task-card';
    card.id = taskId;
    card.innerHTML = `
      <div class="task-card-header">
        <div class="task-intent-badge">
          <span class="intent-tag" id="tag_${taskId}">INTERPRETING</span>
          <span class="task-user-cmd">"${escapeHtml(command)}"</span>
        </div>
        <span class="task-status-pill running" id="pill_${taskId}">RUNNING</span>
      </div>

      <div class="timeline-steps" id="steps_${taskId}">
        <div class="timeline-step-row">
          <span class="step-status-icon"><span class="spinner-sm"></span></span>
          <div class="step-info-col">
            <div class="step-title">Analyzing request & inspecting available tools...</div>
            <div class="step-desc">Windows Desktop & Chromium Browser Adapters</div>
          </div>
        </div>
      </div>
    `;
    return card;
  }

  function updateTaskStatus(taskId, statusClass, text) {
    const pill = document.getElementById(`pill_${taskId}`);
    if (pill) {
      pill.className = `task-status-pill ${statusClass}`;
      pill.textContent = text.toUpperCase();
    }
    if (el.sbTaskState) {
      el.sbTaskState.textContent = `Status: ${text}`;
    }
  }

  function renderTaskPlan(taskId, plan) {
    const tag = document.getElementById(`tag_${taskId}`);
    if (tag) tag.textContent = plan.workflow_type || 'TASK_PLAN';

    const stepsContainer = document.getElementById(`steps_${taskId}`);
    if (!stepsContainer) return;

    stepsContainer.innerHTML = '';
    plan.steps.forEach(s => {
      const row = document.createElement('div');
      row.className = 'timeline-step-row';
      row.id = `step_${taskId}_${s.step_id}`;
      row.innerHTML = `
        <span class="step-status-icon" id="icon_${taskId}_${s.step_id}">⏳</span>
        <div class="step-info-col">
          <div class="step-title">${escapeHtml(s.title)}</div>
          <div class="step-desc">${escapeHtml(s.description)}</div>
        </div>
      `;
      stepsContainer.appendChild(row);
    });
  }

  function renderCompletedSteps(taskId, results) {
    results.forEach(r => {
      const icon = document.getElementById(`icon_${taskId}_${r.step_id}`);
      if (icon) {
        icon.textContent = r.status === 'SUCCESS' ? '✅' : '❌';
      }
      const row = document.getElementById(`step_${taskId}_${r.step_id}`);
      if (row && r.status === 'FAILED' && typeof r.error === 'string' && r.error) {
        const description = row.querySelector('.step-desc');
        if (description) description.textContent = r.error;
      } else if (row && r.output) {
        let note = '';
        if (r.output.app) note = `App: ${r.output.app} (PID: ${r.output.pid || 'N/A'})`;
        else if (r.output.url) note = `Navigated: ${r.output.url}`;
        else if (r.output.result) note = `Calculated: ${r.output.result}`;
        else if (r.output.file_path) note = `Created: ${r.output.filename}`;
        
        if (note) {
          const d = row.querySelector('.step-desc');
          if (d) d.textContent = `${d.textContent} — ${note}`;
        }
      }
    });
  }

  function renderApprovalGate(taskId, res) {
    const card = document.getElementById(taskId);
    if (!card) return;

    const gate = res.pending_approval || {};
    const box = document.createElement('div');
    box.className = 'approval-gate-box';
    box.id = `gate_${taskId}`;
    box.innerHTML = `
      <div class="approval-gate-header">
        <span>🛡️ HUMAN VERIFICATION REQUIRED</span>
      </div>
      <p style="font-size:12.5px; color:#fff;">${escapeHtml(gate.description || 'Consequential desktop action requires explicit approval.')}</p>
      <div class="approval-actions">
        <button class="btn-approve" id="btnApprove_${taskId}">Approve & Execute</button>
        <button class="btn-deny" id="btnDeny_${taskId}">Deny & Cancel</button>
      </div>
    `;
    card.appendChild(box);

    document.getElementById(`btnApprove_${taskId}`)?.addEventListener('click', () => {
      advanceWorkflowApproval(taskId, res.workflow_id, true);
    });
    document.getElementById(`btnDeny_${taskId}`)?.addEventListener('click', () => {
      advanceWorkflowApproval(taskId, res.workflow_id, false);
    });
  }

  function renderActivityReceipt(taskId, receipt) {
    const card = document.getElementById(taskId);
    if (!card) return;

    const box = document.createElement('div');
    box.className = 'activity-receipt-box';
    box.innerHTML = `
      <div class="receipt-header">
        <span>🔐 CRYPTOGRAPHIC ACTIVITY RECEIPT</span>
        <span>SHA-256 VERIFIED</span>
      </div>
      <div class="receipt-json">${escapeHtml(JSON.stringify(receipt, null, 2))}</div>
    `;
    card.appendChild(box);
  }

  function addStepToCard(taskId, icon, title, desc, status) {
    const stepsContainer = document.getElementById(`steps_${taskId}`);
    if (!stepsContainer) return;
    const row = document.createElement('div');
    row.className = 'timeline-step-row';
    row.innerHTML = `
      <span class="step-status-icon">${icon}</span>
      <div class="step-info-col">
        <div class="step-title">${escapeHtml(title)}</div>
        <div class="step-desc">${escapeHtml(desc)}</div>
      </div>
    `;
    stepsContainer.appendChild(row);
  }

  /* ======================================================================
     EMERGENCY STOP
     ====================================================================== */
  async function triggerEmergencyStop() {
    try {
      const resp = await desktopFetch(`${API_BASE}/desktop/stop`, { method: 'POST' });
      const data = await resp.json();
      alert(`🛑 EMERGENCY STOP ACTIVATED: ${data.message || 'All desktop operations halted.'}`);
      state.emergencyStopActive = true;
      if (el.inspStopState) {
        el.inspStopState.textContent = 'ENGAGED';
        el.inspStopState.className = 'text-red';
      }
      logEvent('🛑 EMERGENCY STOP TRIGGERED. All actions halted.');
    } catch (err) {
      alert(`Emergency Stop failed: ${err.message}`);
    }
  }

  /* ======================================================================
     VOICE ASSISTANT (WEB SPEECH API)
     ====================================================================== */
  function setupSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      if (el.btnVoice) {
        el.btnVoice.title = 'Web Speech API not supported in this browser';
        el.btnVoice.style.opacity = '0.4';
      }
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      state.isVoiceRecording = true;
      el.btnVoice?.classList.add('recording');
      if (el.dockVoiceStatus) el.dockVoiceStatus.style.display = 'flex';
      logEvent('Voice recognition listening...');
    };

    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map(r => r[0].transcript)
        .join('');
      if (el.cmdInput) {
        el.cmdInput.value = transcript;
      }
    };

    recognition.onerror = (event) => {
      console.warn('Speech recognition error:', event.error);
      stopVoice();
    };

    recognition.onend = () => {
      stopVoice();
      // If voice captured a command, automatically submit after short pause
      if (el.cmdInput?.value?.trim()) {
        setTimeout(submitCommand, 600);
      }
    };

    function stopVoice() {
      state.isVoiceRecording = false;
      el.btnVoice?.classList.remove('recording');
      if (el.dockVoiceStatus) el.dockVoiceStatus.style.display = 'none';
    }

    el.btnVoice?.addEventListener('click', () => {
      if (state.isVoiceRecording) {
        recognition.stop();
      } else {
        try {
          recognition.start();
        } catch (e) {
          recognition.stop();
        }
      }
    });
  }

  function speakFeedback(text) {
    if (!window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.rate = 1.05;
      utt.pitch = 1.0;
      window.speechSynthesis.speak(utt);
    } catch (e) {
      console.warn('TTS error:', e);
    }
  }

  /* ======================================================================
     BACKGROUND STATUS & PERCEPTION POLLING
     ====================================================================== */
  async function checkAgentStatus() {
    try {
      const resp = await desktopFetch(`${API_BASE}/desktop/status`, {
        headers: { 'Cache-Control': 'no-cache' }
      });

      if (resp.ok) {
        const data = await resp.json();
        setCoreOnline(true, `Core: 127.0.0.1:8000 (${data.platform || 'Windows'})`);

        if (data.active_window) {
          const w = data.active_window;
          if (el.activeWinText) el.activeWinText.textContent = `Active: ${w.process_name || 'Windows'}`;
          if (el.inspWinTitle) el.inspWinTitle.textContent = w.title || 'Untitled Window';
          if (el.inspWinProc) el.inspWinProc.textContent = `Process: ${w.process_name || 'N/A'} (PID: ${w.process_id || 'N/A'})`;
          if (el.inspWinHwnd) el.inspWinHwnd.textContent = `HWND: ${w.hwnd || '0'}`;
          if (el.inspWinRect && w.rect) el.inspWinRect.textContent = `Bounds: [${w.rect.width}x${w.rect.height}] @ (${w.rect.left}, ${w.rect.top})`;
        }

        if (data.emergency_stop_active) {
          if (el.inspStopState) {
            el.inspStopState.textContent = 'ENGAGED';
            el.inspStopState.className = 'text-red';
          }
        } else {
          if (el.inspStopState) {
            el.inspStopState.textContent = 'Disengaged';
            el.inspStopState.className = 'text-green';
          }
        }
      } else {
        setCoreOnline(false, 'Core: Disconnected');
      }
    } catch (e) {
      setCoreOnline(false, 'Core: Disconnected');
    }
  }

  async function refreshPerceptionTree() {
    if (!el.inspControlsList) return;
    el.inspControlsList.innerHTML = '<div class="empty-state">Scanning active window accessibility tree...</div>';

    try {
      const resp = await desktopFetch(`${API_BASE}/desktop/perceive`);
      if (resp.ok) {
        const data = await resp.json();
        const elements = data.elements || [];
        if (el.inspControlCount) el.inspControlCount.textContent = `${elements.length} Controls`;

        if (!elements.length) {
          el.inspControlsList.innerHTML = '<div class="empty-state">No accessible controls detected in active window.</div>';
          return;
        }

        let html = '';
        elements.forEach(c => {
          html += `
            <div class="control-item-row" title="AutomationId: ${c.automation_id || 'none'}">
              <span class="control-type-tag">${escapeHtml(c.control_type)}</span>
              <span class="control-name-text">"${escapeHtml(c.name || '<unnamed>')}"</span>
              <span class="control-size-tag">[${c.rect?.width || 0}x${c.rect?.height || 0}]</span>
            </div>
          `;
        });
        el.inspControlsList.innerHTML = html;
        logEvent(`Perception tree refreshed: ${elements.length} accessible controls found.`);
      }
    } catch (e) {
      el.inspControlsList.innerHTML = `<div class="empty-state text-red">Failed to scan controls: ${e.message}</div>`;
    }
  }

  function setCoreOnline(isOnline, text) {
    if (el.coreDot) el.coreDot.className = `dot ${isOnline ? 'green' : 'red'}`;
    if (el.coreStatusText) el.coreStatusText.textContent = text;
    if (el.sbCompanionDot) el.sbCompanionDot.className = `dot ${isOnline ? 'green' : 'red'}`;
  }

  function setDockExecuting(isExecuting) {
    if (el.btnExecute) el.btnExecute.disabled = isExecuting;
    if (el.dockExecutingStatus) el.dockExecutingStatus.style.display = isExecuting ? 'flex' : 'none';
  }

  /* ======================================================================
     PUBLIC SANDBOX SIMULATION MODE
     ====================================================================== */
  function executeSandboxSimulation(command) {
    const taskId = `sim_${Date.now()}`;
    const cardEl = createTaskCard(taskId, command);
    el.taskCardsContainer.prepend(cardEl);

    updateTaskStatus(taskId, 'running', 'Simulating in Synthetic Sandbox...');
    setDockExecuting(true);
    logEvent(`[Sandbox] Simulating task: "${command}"`);

    setTimeout(() => {
      const tag = document.getElementById(`tag_${taskId}`);
      if (tag) tag.textContent = 'SIMULATED_DEMO';

      addStepToCard(taskId, '🧪', 'Synthetic Perception Check', 'Evaluating sandbox mock environment', 'SUCCESS');
      addStepToCard(taskId, '✅', 'Simulated Operation', `Mock execution of "${command}"`, 'SUCCESS');
      addStepToCard(taskId, '📜', 'Synthetic Activity Receipt', 'Simulated verification certificate', 'SUCCESS');
      
      updateTaskStatus(taskId, 'completed', 'Completed in Sandbox');
      setDockExecuting(false);
      logEvent(`[Sandbox] Simulation complete for: "${command}"`);
    }, 1200);
  }

  /* ======================================================================
     HISTORY, AUDIT, AND STORAGE
     ====================================================================== */
  function loadLocalSettings() {
    try {
      const raw = localStorage.getItem('aegis_settings');
      if (raw) Object.assign(state.settings, JSON.parse(raw));
    } catch (e) {}
  }

  function loadLocalHistory() {
    try {
      const raw = localStorage.getItem('aegis_history');
      if (raw) {
        state.history = JSON.parse(raw);
        if (el.badgeHistoryCount) el.badgeHistoryCount.textContent = state.history.length;
      }
    } catch (e) {}
  }

  function saveTaskToHistory(taskItem) {
    state.history.unshift(taskItem);
    if (state.history.length > 50) state.history.pop();
    try {
      localStorage.setItem('aegis_history', JSON.stringify(state.history));
      if (el.badgeHistoryCount) el.badgeHistoryCount.textContent = state.history.length;
    } catch (e) {}
  }

  function renderHistoryView() {
    if (!el.historyTasksBody) return;
    if (!state.history.length) {
      el.historyTasksBody.innerHTML = '<div class="empty-state">No past tasks recorded. Execute an action to build history.</div>';
      return;
    }

    let html = '<div class="task-cards-container">';
    state.history.forEach(h => {
      html += `
        <div class="task-card">
          <div class="task-card-header">
            <div>
              <span class="intent-tag">HISTORY</span>
              <strong style="margin-left:8px;">"${escapeHtml(h.command)}"</strong>
            </div>
            <span class="task-status-pill completed">${escapeHtml(h.timestamp)}</span>
          </div>
          <div style="font-family:var(--font-mono); font-size:11px; color:var(--text-muted); background:rgba(0,0,0,0.3); padding:8px; border-radius:6px;">
            Receipt Signature: ${escapeHtml(h.receipt?.signature || 'Verified')}
          </div>
        </div>
      `;
    });
    html += '</div>';
    el.historyTasksBody.innerHTML = html;
  }

  function renderSecurityAuditView() {
    if (!el.auditLedgerBody) return;
    if (!state.history.length) {
      el.auditLedgerBody.innerHTML = '<div class="empty-state">No cryptographic receipts recorded yet. Execute a task to view ledger.</div>';
      return;
    }

    let html = '<div class="task-cards-container">';
    state.history.forEach((h, idx) => {
      if (h.receipt) {
        html += `
          <div class="activity-receipt-box">
            <div class="receipt-header">
              <span>RECEIPT #${state.history.length - idx}: "${escapeHtml(h.command)}"</span>
              <span>${escapeHtml(h.timestamp)}</span>
            </div>
            <div class="receipt-json">${escapeHtml(JSON.stringify(h.receipt, null, 2))}</div>
          </div>
        `;
      }
    });
    html += '</div>';
    el.auditLedgerBody.innerHTML = html;
  }

  el.btnClearHistory?.addEventListener('click', () => {
    state.history = [];
    localStorage.removeItem('aegis_history');
    if (el.badgeHistoryCount) el.badgeHistoryCount.textContent = '0';
    renderHistoryView();
  });

  /* ======================================================================
     HELPERS & UTILITIES
     ====================================================================== */
  function logEvent(msg) {
    if (!el.eventLogBox) return;
    const timeStr = new Date().toLocaleTimeString();
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    entry.innerHTML = `<span class="log-time">[${timeStr}]</span> ${escapeHtml(msg)}`;
    el.eventLogBox.appendChild(entry);
    el.eventLogBox.scrollTop = el.eventLogBox.scrollHeight;
  }

  function capitalize(s) {
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Start Application
  document.addEventListener('DOMContentLoaded', () => {
    const tokenInput = document.getElementById('settingToken');
    if (tokenInput) {
      tokenInput.value = sessionStorage.getItem('aegis_token') || '';
      tokenInput.addEventListener('change', () => sessionStorage.setItem('aegis_token', tokenInput.value.trim()));
    }
    init();
  });

})();
