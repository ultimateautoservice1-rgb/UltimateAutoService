import { BILLING_CONFIG } from '../Core/Config.js';

let timerSecondsRemaining = BILLING_CONFIG.TIMER_SECONDS;
let timerIntervalId = null;
let timerRunning = false;

export function updateTenMinuteTimerUI() {
    const displayEl = document.getElementById('ten-min-timer-display');
    const toggleBtn = document.getElementById('timer-toggle-btn');
    if (!displayEl) return;

    const mins = Math.floor(timerSecondsRemaining / 60);
    const secs = timerSecondsRemaining % 60;
    displayEl.textContent = `⏱️ ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    if (timerSecondsRemaining <= 60) {
        displayEl.classList.add('timer-warning');
    } else {
        displayEl.classList.remove('timer-warning');
    }

    if (toggleBtn) {
        toggleBtn.textContent = timerRunning ? 'Pausar' : 'Iniciar';
    }
}

export function toggleTenMinuteTimer() {
    if (timerRunning) {
        clearInterval(timerIntervalId);
        timerIntervalId = null;
        timerRunning = false;
        updateTenMinuteTimerUI();
        return;
    }

    if (timerSecondsRemaining <= 0) {
        timerSecondsRemaining = BILLING_CONFIG.TIMER_SECONDS;
    }

    timerRunning = true;
    updateTenMinuteTimerUI();

    timerIntervalId = setInterval(() => {
        if (timerSecondsRemaining > 0) {
            timerSecondsRemaining -= 1;
            updateTenMinuteTimerUI();
        } else {
            clearInterval(timerIntervalId);
            timerIntervalId = null;
            timerRunning = false;
            updateTenMinuteTimerUI();
            alert('⏱️ Se cumplieron los 10 minutos del temporizador.');
        }
    }, 1000);
}

export function resetTenMinuteTimer() {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
    timerRunning = false;
    timerSecondsRemaining = BILLING_CONFIG.TIMER_SECONDS;
    updateTenMinuteTimerUI();
}

window.toggleTenMinuteTimer = toggleTenMinuteTimer;
window.resetTenMinuteTimer = resetTenMinuteTimer;