import { AUTH_CONFIG, DEFAULT_DESCRIPTIONS } from './Core/Config.js';
import { getFormattedUSDateTime } from './Core/DateUtils.js';
import { refreshClientsCache, refreshNotesCache } from './Services/SupabaseService.js';
import './Services/BackupService.js';
import { resetTenMinuteTimer, toggleTenMinuteTimer, updateTenMinuteTimerUI } from './Modules/TimerModule.js';
import './Modules/UsersModule.js';
import { checkAndShowCalendarAlertsOnEntry, renderCalendarScreen } from './Modules/CalendarModule.js';
import {
    addNoteReminder,
    deleteNoteReminder,
    renderNotesList,
    renderStartupNotesBanner,
    toggleNoteDone
} from './Modules/NotesModule.js';
import './Modules/AuditModule.js';
import {
    formatInvoiceNumber,
    getInvoiceNumber,
    updateInvoiceDisplay
} from './Modules/InvoicesModule.js';
import {
    addItem,
    applyDocMode,
    bindPlateAutocompleteListener,
    editSavedInvoice,
    getCurrentDocMode,
    getCurrentPaymentStatus,
    getEditingInvoiceId,
    resetInvoiceForm,
    setInvoiceSessionState,
    viewSavedInvoice
} from './Modules/InvoiceEditorModule.js';
import {
    openNewInvoiceFlow,
    renderArchiveScreen,
    renderClientList,
    renderGlobalMonthlySummary,
    resetDebtsNavigationState,
    resetGlobalMonthlyNavigationState,
    updateSearchUI
} from './Modules/DebtsReportsModule.js';

const invoiceTemplateEl = document.getElementById('invoice-template');
window.invoiceTemplateHtml = invoiceTemplateEl ? invoiceTemplateEl.outerHTML : '';

export async function showScreen(screenId) {
    await refreshClientsCache();
    if (screenId === 'main-menu' || screenId === 'notes-screen') {
        await refreshNotesCache();
    }

    document.querySelectorAll('.screen').forEach(screen => {
        screen.classList.remove('active');
    });
    const targetScreen = document.getElementById(screenId);
    if (targetScreen) targetScreen.classList.add('active');

    const clientListDiv = document.getElementById('client-list');
    const invoiceClientListDiv = document.getElementById('invoice-client-list');
    const currentPaymentStatus = getCurrentPaymentStatus();

    if (screenId === 'main-menu') {
        renderStartupNotesBanner();
    } else if (screenId === 'clients-screen') {
        renderClientList(clientListDiv, false);
    } else if (screenId === 'select-client-invoice') {
        renderClientList(invoiceClientListDiv, currentPaymentStatus === 'pending' ? 'pending' : true);
    } else if (screenId === 'search-invoices-screen') {
        updateSearchUI();
    } else if (screenId === 'debts-screen') {
        resetDebtsNavigationState();
        window.renderDebtsScreen && window.renderDebtsScreen();
    } else if (screenId === 'notes-screen') {
        renderNotesList();
    } else if (screenId === 'archive-screen') {
        renderArchiveScreen();
    } else if (screenId === 'calendar-screen') {
        renderCalendarScreen();
    } else if (screenId === 'users-screen') {
        window.renderUsersScreen && window.renderUsersScreen();
    } else if (screenId === 'monthly-summary-screen') {
        resetGlobalMonthlyNavigationState();
        renderGlobalMonthlySummary();
    }
}

window.showScreen = showScreen;

function initializeApp() {
    const descriptionSelector = document.getElementById('descriptionSelector');
    const customDescEl = document.getElementById('customDescription');
    const itemTotalEl = document.getElementById('itemTotal');
    const currentDateInput = document.getElementById('currentDateInput');
    const customerPhoneInput = document.getElementById('customer-phone');
    const totalCheckboxes = document.querySelectorAll('#invoice-content input[name="warranty"]');

    if (descriptionSelector && descriptionSelector.options.length === 0) {
        DEFAULT_DESCRIPTIONS.forEach(desc => {
            const option = document.createElement('option');
            option.value = desc.includes('Other') ? 'OTHER' : desc;
            option.textContent = desc;
            descriptionSelector.appendChild(option);
        });
    }

    if (descriptionSelector && customDescEl) {
        descriptionSelector.addEventListener('change', function () {
            if (this.value === 'OTHER') {
                customDescEl.style.display = 'block';
                customDescEl.value = '';
                customDescEl.style.height = '42px';
                customDescEl.focus();
            } else {
                customDescEl.style.display = 'none';
            }
        });

        customDescEl.addEventListener('input', function () {
            this.style.height = 'auto';
            this.style.height = this.scrollHeight + 'px';
        });

        customDescEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.stopPropagation();
            }
        });
    }

    if (customerPhoneInput) {
        customerPhoneInput.addEventListener('input', function () {
            this.value = this.value.replace(/[^0-9]/g, '');
        });
    }

    totalCheckboxes.forEach(checkbox => {
        checkbox.addEventListener('change', function () {
            if (this.checked) {
                totalCheckboxes.forEach(otherCheckbox => {
                    if (otherCheckbox !== this) {
                        otherCheckbox.checked = false;
                    }
                });
            }
        });
    });

    const addItemForm = document.getElementById('addItemForm');
    if (addItemForm && descriptionSelector && customDescEl && itemTotalEl) {
        addItemForm.addEventListener('submit', function (event) {
            event.preventDefault();
            const selectedDescription = descriptionSelector.value;
            const customText = customDescEl.value.trim();
            const rawCost = itemTotalEl.value.trim();
            const finalCost = rawCost === '' ? 0 : parseFloat(rawCost);
            const isTaxable = Boolean(document.getElementById('isTaxableCheck')?.checked);

            let finalDescription = '';

            if (selectedDescription === 'OTHER') {
                if (customText === '') {
                    alert('Please enter the custom labor/part description.');
                    customDescEl.focus();
                    return;
                }
                finalDescription = customText;
            } else if (selectedDescription.includes('Select')) {
                alert("Please select a job or choose 'Other'.");
                return;
            } else {
                finalDescription = selectedDescription;
            }

            if (!isNaN(finalCost) && finalCost >= 0) {
                addItem(finalDescription, finalCost, isTaxable);
                this.reset();
                customDescEl.style.display = 'none';
                customDescEl.value = '';
                customDescEl.style.height = '42px';
            } else {
                alert('Please enter a valid non-negative cost.');
                itemTotalEl.focus();
            }
        });

        itemTotalEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                addItemForm.requestSubmit();
            }
        });
    }

    const carDetailsInputs = [
        'car-plate',
        'car-year',
        'car-make',
        'car-model',
        'car-mileage',
        'car-vin',
        'customer-phone',
        'customer-license'
    ].map(id => document.getElementById(id));

    carDetailsInputs.forEach((input, idx) => {
        if (!input) return;
        input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                for (let i = idx + 1; i < carDetailsInputs.length; i++) {
                    const nextInput = carDetailsInputs[i];
                    if (nextInput && !nextInput.disabled && !nextInput.readOnly && nextInput.offsetParent !== null) {
                        nextInput.focus();
                        break;
                    }
                }
            }
        });
    });

    const inspectionDescInput = document.getElementById('inspectionDescInput');
    if (inspectionDescInput) {
        inspectionDescInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                window.addInspectionRow && window.addInspectionRow();
            }
        });
    }

    bindPlateAutocompleteListener();

    if (currentDateInput) currentDateInput.value = getFormattedUSDateTime();
    updateInvoiceDisplay();
    updateTenMinuteTimerUI();
}

const loginForm = document.getElementById('login-form');
if (loginForm) {
    loginForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        const user = document.getElementById('username').value;
        const pass = document.getElementById('password').value;
        const message = document.getElementById('login-message');

        if (user === AUTH_CONFIG.CORRECT_USER && pass === AUTH_CONFIG.CORRECT_PASS) {
            try {
                await refreshClientsCache();
                await refreshNotesCache();
            } catch (e) {
                console.error('Supabase Init failed', e);
            }

            const loginOverlay = document.getElementById('login-overlay');
            const appContainer = document.getElementById('app-container');
            if (loginOverlay) loginOverlay.style.display = 'none';
            if (appContainer) appContainer.style.display = 'block';

            initializeApp();
            await showScreen('main-menu');
            checkAndShowCalendarAlertsOnEntry();
        } else if (message) {
            message.textContent = 'Invalid username or password.';
        }
    });
}

(function initBackButtonGuard() {
    if (!window.history || !window.history.pushState) return;

    window.history.pushState({ appGuard: true }, '', window.location.href);

    window.addEventListener('popstate', function () {
        window.history.pushState({ appGuard: true }, '', window.location.href);

        const invoiceScreen = document.getElementById('invoice-content');
        const isEditingInvoice = invoiceScreen && invoiceScreen.classList.contains('active');

        if (isEditingInvoice) {
            const leave = confirm('¿Seguro que quieres salir de la factura/inspección actual? Los cambios no guardados se perderán.');
            if (leave && typeof window.cancelInvoice === 'function') {
                window.cancelInvoice();
            }
            return;
        }

        const mainMenu = document.getElementById('main-menu');
        const appContainerEl = document.getElementById('app-container');
        if (appContainerEl && appContainerEl.style.display !== 'none' && mainMenu && !mainMenu.classList.contains('active')) {
            showScreen('main-menu');
        }
    });

    window.addEventListener('beforeunload', function (e) {
        const invoiceScreen = document.getElementById('invoice-content');
        const isEditingInvoice = invoiceScreen && invoiceScreen.classList.contains('active');
        if (isEditingInvoice) {
            e.preventDefault();
            e.returnValue = '';
        }
    });
})();

export {
    addNoteReminder,
    applyDocMode,
    deleteNoteReminder,
    editSavedInvoice,
    formatInvoiceNumber,
    getCurrentDocMode,
    getEditingInvoiceId,
    getInvoiceNumber,
    openNewInvoiceFlow,
    resetInvoiceForm,
    resetTenMinuteTimer,
    setInvoiceSessionState,
    toggleNoteDone,
    toggleTenMinuteTimer,
    viewSavedInvoice
};