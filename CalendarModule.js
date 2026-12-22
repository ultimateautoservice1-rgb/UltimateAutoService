import { escapeHtml, getLocalDateInputString, parseDateOnlyLocal } from '../Core/DateUtils.js';
import {
    getCalendarEvents,
    getShownCalendarAlerts,
    markCalendarAlertShown,
    saveCalendarEvents
} from '../Services/StorageService.js';

let calendarViewDate = new Date();
let selectedCalendarDateStr = getLocalDateInputString(new Date());

export function checkAndShowCalendarAlertsOnEntry() {
    const overlay = document.getElementById('calendar-alert-overlay');
    if (!overlay) return;

    const events = getCalendarEvents();
    if (events.length === 0) return;

    const todayMidnight = parseDateOnlyLocal(getLocalDateInputString(new Date()));
    const shown = getShownCalendarAlerts();

    for (const ev of events) {
        if (!ev || !ev.date || ev.done) continue;
        const evMidnight = parseDateOnlyLocal(ev.date);
        if (!evMidnight) continue;

        const diffDays = Math.round((evMidnight.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24));

        if (diffDays === 1) {
            const keyBefore = `${ev.id}_before_day`;
            if (!shown[keyBefore]) {
                markCalendarAlertShown(keyBefore);
                document.getElementById('calendar-alert-badge').textContent = '⏳ AVISO PREVIO (UN DÍA ANTES)';
                document.getElementById('calendar-alert-title').textContent = ev.title || 'Actividad Programada';
                document.getElementById('calendar-alert-meta').textContent = `Programado para mañana: ${ev.date} a las ${ev.time || '09:00'}`;
                document.getElementById('calendar-alert-body').textContent = `Recuerda lo que tienes marcado para mañana:\n• ${ev.title} (${ev.time || '09:00'})`;
                overlay.style.display = 'flex';
                return;
            }
        }

        if (diffDays === 0) {
            const keyOnDay = `${ev.id}_on_day`;
            if (!shown[keyOnDay]) {
                markCalendarAlertShown(keyOnDay);
                document.getElementById('calendar-alert-badge').textContent = '📌 RECORDATORIO DE HOY';
                document.getElementById('calendar-alert-title').textContent = ev.title || 'Actividad de Hoy';
                document.getElementById('calendar-alert-meta').textContent = `Hoy: ${ev.date} a las ${ev.time || '09:00'}`;
                document.getElementById('calendar-alert-body').textContent = `Hoy toca:\n• ${ev.title} (${ev.time || '09:00'})`;
                overlay.style.display = 'flex';
                return;
            }
        }
    }
}

export function dismissCalendarAlert() {
    const overlay = document.getElementById('calendar-alert-overlay');
    if (overlay) overlay.style.display = 'none';
}

export function openCalendarFromAlert() {
    dismissCalendarAlert();
    if (window.showScreen) window.showScreen('calendar-screen');
}

export function changeCalendarMonth(deltaMonths) {
    calendarViewDate = new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth() + deltaMonths, 1);
    renderCalendarScreen();
}

export function selectCalendarDay(dateStr) {
    selectedCalendarDateStr = dateStr;
    const dateInput = document.getElementById('cal-event-date');
    if (dateInput) dateInput.value = dateStr;
    renderCalendarScreen();
}

export function addCalendarEvent() {
    const dateInput = document.getElementById('cal-event-date');
    const timeInput = document.getElementById('cal-event-time');
    const titleInput = document.getElementById('cal-event-title');

    const dateVal = dateInput ? dateInput.value : '';
    const timeVal = timeInput ? (timeInput.value || '09:00') : '09:00';
    const titleVal = titleInput ? titleInput.value.trim() : '';

    if (!dateVal) {
        alert('Selecciona una fecha en el calendario.');
        return;
    }
    if (!titleVal) {
        alert('Escribe qué hay que hacer ese día.');
        return;
    }

    const events = getCalendarEvents();
    events.push({
        id: Date.now(),
        date: dateVal,
        time: timeVal,
        title: titleVal,
        done: false
    });
    saveCalendarEvents(events);

    selectedCalendarDateStr = dateVal;
    const dObj = parseDateOnlyLocal(dateVal);
    if (dObj) {
        calendarViewDate = new Date(dObj.getFullYear(), dObj.getMonth(), 1);
    }

    if (titleInput) titleInput.value = '';
    renderCalendarScreen();
}

export function toggleCalendarEventDone(eventId) {
    const events = getCalendarEvents().map(ev =>
        Number(ev.id) === Number(eventId) ? { ...ev, done: !ev.done } : ev
    );
    saveCalendarEvents(events);
    renderCalendarScreen();
}

export function deleteCalendarEvent(eventId) {
    if (!confirm('¿Borrar este marcado del calendario?')) return;
    const events = getCalendarEvents().filter(ev => Number(ev.id) !== Number(eventId));
    saveCalendarEvents(events);
    renderCalendarScreen();
}

export function renderCalendarScreen() {
    const gridEl = document.getElementById('calendar-almanac-grid');
    const labelEl = document.getElementById('calendar-month-label');
    const detailEl = document.getElementById('calendar-selected-day-panel');
    const dateInput = document.getElementById('cal-event-date');
    if (!gridEl || !labelEl || !detailEl) return;

    if (dateInput && !dateInput.value) {
        dateInput.value = selectedCalendarDateStr;
    }

    const year = calendarViewDate.getFullYear();
    const month = calendarViewDate.getMonth();
    const monthNames = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    labelEl.textContent = `${monthNames[month]} ${year}`;

    const firstDayOfMonth = new Date(year, month, 1);
    const startWeekday = (firstDayOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();

    const todayStr = getLocalDateInputString(new Date());
    const events = getCalendarEvents();

    gridEl.innerHTML = '';

    for (let i = startWeekday - 1; i >= 0; i--) {
        const dayNum = prevMonthDays - i;
        const cell = document.createElement('div');
        cell.className = 'cal-day-cell cal-day-muted';
        cell.innerHTML = `<div class="cal-day-number">${dayNum}</div>`;
        gridEl.appendChild(cell);
    }

    for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const dayEvents = events.filter(ev => ev.date === dateStr);

        const cell = document.createElement('div');
        cell.className = 'cal-day-cell';
        if (dateStr === todayStr) cell.classList.add('cal-day-today');
        if (dateStr === selectedCalendarDateStr) cell.classList.add('cal-day-selected');
        cell.onclick = () => selectCalendarDay(dateStr);

        const pillsHtml = dayEvents.slice(0, 3).map(ev =>
            `<div class="cal-event-pill">${ev.done ? '✓ ' : ''}${escapeHtml(ev.time || '')} ${escapeHtml(ev.title)}</div>`
        ).join('');

        const moreHtml = dayEvents.length > 3
            ? `<div style="font-size:10px; color:#0d6efd; font-weight:bold; margin-top:2px;">+${dayEvents.length - 3} más</div>`
            : '';

        cell.innerHTML = `
            <div class="cal-day-number">${d}</div>
            <div>${pillsHtml}${moreHtml}</div>
        `;
        gridEl.appendChild(cell);
    }

    const totalCellsSoFar = gridEl.children.length;
    const remainder = totalCellsSoFar % 7;
    if (remainder !== 0) {
        const trailing = 7 - remainder;
        for (let t = 1; t <= trailing; t++) {
            const cell = document.createElement('div');
            cell.className = 'cal-day-cell cal-day-muted';
            cell.innerHTML = `<div class="cal-day-number">${t}</div>`;
            gridEl.appendChild(cell);
        }
    }

    const daySelectedEvents = events.filter(ev => ev.date === selectedCalendarDateStr);
    detailEl.innerHTML = `
        <h3 style="margin-bottom:10px; font-size:14px; color:#0f172a;">📌 Marcado para el día: ${escapeHtml(selectedCalendarDateStr)}</h3>
        ${daySelectedEvents.length === 0
            ? '<p style="color:#64748b; font-size:12px;">No hay actividades marcadas para este día.</p>'
            : daySelectedEvents.map(ev => `
                <div style="display:flex; justify-content:space-between; align-items:center; background:#fff; border:1px solid #e2e8f0; border-radius:6px; padding:8px 12px; margin-bottom:8px; gap:10px;">
                    <div>
                        <strong style="color:#0d6efd;">🕒 ${escapeHtml(ev.time || '09:00')}</strong> —
                        <span style="${ev.done ? 'text-decoration:line-through; color:#888;' : 'font-weight:bold; color:#1e293b;'}">${escapeHtml(ev.title)}</span>
                    </div>
                    <div style="display:flex; gap:6px;">
                        <button type="button" onclick="toggleCalendarEventDone(${ev.id})" style="background:${ev.done ? '#6c757d' : '#198754'}; color:#fff; border:none; padding:4px 9px; border-radius:4px; font-size:11px; font-weight:bold;">
                            ${ev.done ? 'Reabrir' : 'Listo'}
                        </button>
                        <button type="button" onclick="deleteCalendarEvent(${ev.id})" style="background:#dc3545; color:#fff; border:none; padding:4px 9px; border-radius:4px; font-size:11px; font-weight:bold;">
                            Borrar
                        </button>
                    </div>
                </div>
            `).join('')
        }
    `;
}

window.dismissCalendarAlert = dismissCalendarAlert;
window.openCalendarFromAlert = openCalendarFromAlert;
window.changeCalendarMonth = changeCalendarMonth;
window.selectCalendarDay = selectCalendarDay;
window.addCalendarEvent = addCalendarEvent;
window.toggleCalendarEventDone = toggleCalendarEventDone;
window.deleteCalendarEvent = deleteCalendarEvent;
window.renderCalendarScreen = renderCalendarScreen;