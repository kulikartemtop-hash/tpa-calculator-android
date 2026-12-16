(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.TpaUpdateProgress = api;
}(this, function () {
    'use strict';
    var labels = {
        queued: 'Ожидаем начало скачивания',
        running: 'Скачивается обновление',
        paused: 'Загрузка на паузе',
        checking: 'Проверяем APK',
        installer: 'Обновление скачано',
        permission: 'Нужно разрешение Android',
        permission_denied: 'Установка не разрешена',
        invalid_link: 'Ссылка на APK недействительна',
        start_failed: 'Не удалось начать загрузку',
        failed: 'Не удалось скачать обновление',
        install_failed: 'Не удалось открыть APK'
    };
    var details = {
        permission: 'Разрешите установку для TPA Premium в настройках Android.',
        permission_denied: 'Разрешите установку для TPA Premium и попробуйте снова.',
        invalid_link: 'Проверьте обновления снова в настройках.',
        start_failed: 'Проверьте свободное место и попробуйте снова.',
        failed: 'Проверьте подключение и попробуйте снова через «Обновления».',
        install_failed: 'Пакет повреждён или не подходит для этой версии.',
        installer: 'Подтвердите установку в системном окне Android.',
        checking: 'Проверяем скачанный файл перед открытием установщика.'
    };

    function bytesText(bytes) {
        if (bytes < 1024) return bytes + ' Б';
        var divisor = bytes < 1024 * 1024 ? 1024 : bytes < 1024 * 1024 * 1024 ? 1024 * 1024 : 1024 * 1024 * 1024;
        var unit = divisor === 1024 ? 'КБ' : divisor === 1024 * 1024 ? 'МБ' : 'ГБ';
        return (bytes / divisor).toFixed(1).replace(/\.0$/, '').replace('.', ',') + ' ' + unit;
    }

    function view(raw) {
        if (typeof raw === 'string') {
            try { raw = JSON.parse(raw); } catch (e) { return null; }
        }
        if (!raw || typeof raw !== 'object') return null;
        var state = raw.state;
        if (state === 'idle') return { state: 'idle', hidden: true };
        if (!Object.prototype.hasOwnProperty.call(labels, state)) return null;
        var bytes = Number.isSafeInteger(raw.bytes) && raw.bytes >= 0 ? raw.bytes : 0;
        var total = Number.isSafeInteger(raw.total) && raw.total > 0 && raw.total >= bytes ? raw.total : -1;
        var active = state === 'queued' || state === 'running' || state === 'paused';
        var finished = state === 'checking' || state === 'installer';
        var percent = finished ? 100 : active && total > 0 ? Math.min(99, Math.floor(bytes / total * 100)) : null;
        var amount = active || finished
            ? (total > 0 ? bytesText(bytes) + ' из ' + bytesText(total)
                : bytes > 0 ? 'Скачано ' + bytesText(bytes)
                    : active ? 'Скачано 0 Б' : '')
            : '';
        return {
            state: state, hidden: false, title: labels[state], amount: amount,
            note: details[state] || (state === 'paused' ? 'Продолжится автоматически, когда загрузка станет доступна.'
                : active && total < 0 && state !== 'queued' ? 'Общий размер пока неизвестен.' : ''),
            percent: percent, track: active || finished, terminal: !active && state !== 'checking' && state !== 'permission',
            animate: state !== 'paused'
        };
    }

    return { view: view };
}));
