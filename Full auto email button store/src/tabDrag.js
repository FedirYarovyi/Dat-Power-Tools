// tabDrag.js

export const TabDragManager = {
    TAB_ORDER_KEY: 'datTabOrder',
    tabContainerSelector: '.mat-tab-header .mat-tab-labels',
    tabSelector: '.mat-tab-label:not(.mat-tab-disabled)',
    _config: null,

    init(config) {
        this._config = config;
        this.applyDraggability();
        this.restoreTabOrder();
    },

    checkDOM(config) {
        if (!config.dragTabsEnabled) return;
        const container = document.querySelector(this.tabContainerSelector);
        if (container && !container.dataset.datTabsDraggable) {
            console.log('DAT Power Tools: Initializing tab drag and drop.');
            container.dataset.datTabsDraggable = 'true';
            this.init(config);
        }
    },

    getTabs() {
        return Array.from(document.querySelectorAll(this.tabSelector));
    },

    applyDraggability() {
        const tabs = this.getTabs();
        tabs.forEach((tab, index) => {
            // Используем aria-controls для стабильного ID, так как он привязан к панели контента
            const stableId = tab.getAttribute('aria-controls');
            if (stableId) {
                tab.dataset.datTabId = stableId;
            } else if (!tab.dataset.datTabId) {
                // Фоллбэк на случай, если aria-controls отсутствует
                tab.dataset.datTabId = `dat-tab-fallback-${Date.now()}-${index}`;
            }

            if (tab.dataset.datDraggableApplied) return; // Предотвращаем повторное навешивание слушателей
            tab.dataset.datDraggableApplied = 'true';

            tab.setAttribute('draggable', 'true');

            tab.addEventListener('dragstart', this.handleDragStart.bind(this));
            tab.addEventListener('dragend', this.handleDragEnd.bind(this));
            tab.addEventListener('dragover', this.handleDragOver.bind(this));
            tab.addEventListener('drop', this.handleDrop.bind(this));
        });
    },

    handleDragStart(e) {
        e.target.classList.add('dat-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', e.target.dataset.datTabId);
    },

    handleDragEnd(e) {
        e.target.classList.remove('dat-dragging');
    },

    handleDragOver(e) {
        e.preventDefault();
        const draggingTab = document.querySelector('.dat-dragging');
        if (!draggingTab) return;
        
        const overTab = e.target.closest(this.tabSelector);
        if (!overTab || draggingTab === overTab) return;

        const container = overTab.parentNode;
        const afterElement = this._getDragAfterElement(container, e.clientX);
        
        if (afterElement === null) {
            container.appendChild(draggingTab);
        } else {
            container.insertBefore(draggingTab, afterElement);
        }
    },

    _getDragAfterElement(container, x) {
        const draggableElements = [...container.querySelectorAll(`${this.tabSelector}:not(.dat-dragging)`)];
        return draggableElements.reduce((closest, child) => {
            const box = child.getBoundingClientRect();
            const offset = x - box.left - box.width / 2;
            if (offset < 0 && offset > closest.offset) {
                return { offset: offset, element: child };
            } else {
                return closest;
            }
        }, { offset: Number.NEGATIVE_INFINITY }).element;
    },

    handleDrop(e) {
        e.preventDefault();
        this.saveTabOrder();
    },

    async saveTabOrder() {
        const tabs = this.getTabs();
        const newOrder = tabs.map(tab => tab.dataset.datTabId).filter(Boolean);
        if (newOrder.length > 0) {
            await chrome.storage.local.set({ [this.TAB_ORDER_KEY]: newOrder });
        }
    },

    async restoreTabOrder() {
        const result = await chrome.storage.local.get(this.TAB_ORDER_KEY);
        const savedOrder = result[this.TAB_ORDER_KEY];

        const container = document.querySelector(this.tabContainerSelector);
        if (!container) return;

        // Убедимся, что у всех вкладок есть ID перед восстановлением порядка
        this.getTabs().forEach((tab, index) => {
            if (!tab.dataset.datTabId) {
                const stableId = tab.getAttribute('aria-controls');
                if (stableId) {
                    tab.dataset.datTabId = stableId;
                } else {
                    tab.dataset.datTabId = `dat-tab-fallback-${Date.now()}-${index}`;
                }
            }
        });

        if (!savedOrder || !Array.isArray(savedOrder)) {
            this.saveTabOrder(); // Сохраняем начальный порядок, если его нет
            return;
        }

        const tabsMap = new Map(this.getTabs().map(tab => [tab.dataset.datTabId, tab]));
        const orderedTabs = [];

        // Собираем вкладки в сохраненном порядке
        savedOrder.forEach(tabId => {
            if (tabsMap.has(tabId)) {
                orderedTabs.push(tabsMap.get(tabId));
                tabsMap.delete(tabId);
            }
        });
        // Добавляем новые вкладки (которых не было в сохраненном порядке) в конец
        tabsMap.forEach(tabElement => orderedTabs.push(tabElement));
        // Перемещаем вкладки в контейнере в соответствии с новым порядком
        orderedTabs.forEach(tabElement => container.appendChild(tabElement));

        // ИСПРАВЛЕНИЕ: Перемещаем кнопки управления ("Add", "Close All") обратно в конец контейнера
        const controlElements = Array.from(container.children).filter(el => !el.matches(this.tabSelector));
        controlElements.forEach(el => container.appendChild(el));

        if (tabsMap.size > 0) this.saveTabOrder(); // Сохраняем порядок, если были добавлены новые вкладки
    }
};
