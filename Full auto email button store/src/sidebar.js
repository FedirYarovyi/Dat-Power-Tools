// sidebar.js

import { ICONS } from './feature_config.js';

export const SidebarManager = {
    sidebarHidden: true,
    sidebarWidth: 212,
    btnId: 'dat-toggle-btn',
    _config: null,

    init(config) {
        this._config = config;
        this.createButton();
        this.update();
        // Слушаем изменения истории (SPA навигация)
        window.addEventListener('popstate', () => setTimeout(() => this.updateState(), 500));
    },

    createButton() {
        if (document.getElementById(this.btnId)) return;
        const btn = document.createElement('div');
        btn.id = this.btnId;
        btn.innerHTML = ICONS.menu;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggle();
        });
        document.body.appendChild(btn);
    },

    update() {
        if (this._config.sidebarCloserEnabled) {
            document.body.classList.add('dat-sidebar-enabled');
            this.sidebarHidden = true; // При включении всегда скрываем сначала
            this.updateState();
        } else {
            document.body.classList.remove('dat-sidebar-enabled');
            this.resetToNormal();
        }
    },

    toggle() {
        this.sidebarHidden = !this.sidebarHidden;
        this.updateState();
        setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
    },

    getElements() {
        return {
            sidebar: document.querySelector('.mat-drawer.nav-left-nav'),
            content: document.querySelector('.mat-drawer-content'),
            button: document.getElementById(this.btnId)
        };
    },

    updateState() {
        if (!this._config.sidebarCloserEnabled) return;

        const { sidebar, content, button } = this.getElements();
        if (!sidebar || !content || !button) return;

        if (this.sidebarHidden) {
            // МЕНЮ СКРЫТО
            sidebar.style.transform = 'translate3d(-100%, 0, 0)';
            sidebar.style.visibility = 'hidden';
            content.style.marginLeft = '0px';
            button.classList.remove('is-open');
            button.innerHTML = ICONS.menu;
        } else {
            // МЕНЮ ОТКРЫТО
            sidebar.style.transform = 'none';
            sidebar.style.visibility = 'visible';
            content.style.marginLeft = `${this.sidebarWidth}px`;
            button.classList.add('is-open');
            button.innerHTML = ICONS.close;
        }
    },

    resetToNormal() {
        // Возвращаем стандартный вид сайта
        const { sidebar, content } = this.getElements();
        if (sidebar) {
            sidebar.style.transform = '';
            sidebar.style.visibility = '';
        }
        if (content) {
            content.style.marginLeft = '';
        }
    },

    // Вызывается обсервером, чтобы держать состояние
    checkDOM() {
        if (!this._config.sidebarCloserEnabled) return;
        
        if (!document.getElementById(this.btnId)) {
            this.createButton();
            this.updateState();
        }
        
        const { sidebar } = this.getElements();
        // Если DAT сам решил показать меню, а мы хотим скрыть
        if (sidebar && this.sidebarHidden && sidebar.style.visibility !== 'hidden') {
            this.updateState();
        }
    }
};
