(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.TpaVoice = api;
}(this, function () {
    'use strict';
    var ones = {ноль:0, нуль:0, один:1, одна:1, одно:1, два:2, две:2, три:3, четыре:4,
        пять:5, шесть:6, семь:7, восемь:8, девять:9};
    var teens = {десять:10, одиннадцать:11, двенадцать:12, тринадцать:13, четырнадцать:14,
        пятнадцать:15, шестнадцать:16, семнадцать:17, восемнадцать:18, девятнадцать:19};
    var tens = {двадцать:20, тридцать:30, сорок:40, пятьдесят:50, шестьдесят:60,
        семьдесят:70, восемьдесят:80, девяносто:90};
    var hundreds = {сто:100, двести:200, триста:300, четыреста:400, пятьсот:500,
        шестьсот:600, семьсот:700, восемьсот:800, девятьсот:900};
    var ranks = {тысяча:1000, тысячи:1000, тысяч:1000, миллион:1000000, миллиона:1000000, миллионов:1000000};
    var ordinals = ['первый','второй','третий','четвертый','пятый','шестой','седьмой','восьмой',
        'девятый','десятый','одиннадцатый','двенадцатый','тринадцатый','четырнадцатый'];
    var own = function (map, key) { return Object.prototype.hasOwnProperty.call(map, key); };
    var max = 9999999;

    function clean(s) {
        return String(s == null ? '' : s).slice(0, 1000).replace(/№/g, ' ')
            .normalize('NFKC').toLowerCase().replace(/ё/g, 'е')
            .replace(/[−–—]/g, '-').replace(/(^|\s)tpa(?=[\s\d-]|$)/g, '$1тпа')
            .replace(/(^|\s)тпа-(?=\d)|(^|\s)тпа(?=\d)/g, function (_, a, b) { return (a || b || '') + 'тпа '; })
            .replace(/(^|\s)(?:станок|станке) (тпа|т п а)(?=\s|$)/g, '$1$2').replace(/[:;!?«»"()[\]]/g, ' ')
            // Keep decimal punctuation (including invalid multiple decimal points) in numeric tokens.
            .replace(/(^|[^0-9])[.,]+(?=\s|$)/g, '$1 ')
            .replace(/([0-9])[.,]+(?=\s+(?!\s*\d)|$)/g, '$1 ')
            .replace(/\s+/g, ' ').trim();
    }

    function integer(s) {
        if (/^\d+$/.test(s)) return Number(s) <= max ? Number(s) : null;
        if (!s) return null;
        var tokens = s.split(' '), value = 0, group = 0, slot = 4, limit = Infinity;
        for (var i = 0; i < tokens.length; i++) {
            var word = tokens[i];
            if (own(ranks, word)) {
                if (ranks[word] >= limit || (group === 0 && slot !== 4)) return null;
                value += (group || 1) * ranks[word];
                limit = ranks[word];
                slot = 4;
                group = 0;
            } else if (own(hundreds, word) && slot > 3) {
                group += hundreds[word]; slot = 3;
            } else if (own(tens, word) && slot > 2) {
                group += tens[word]; slot = 2;
            } else if (own(teens, word) && slot > 2) {
                group += teens[word]; slot = 1;
            } else if (own(ones, word) && slot > 1 && (ones[word] > 0 || tokens.length === 1)) {
                group += ones[word]; slot = 1;
            } else return null;
        }
        value += group;
        return value <= max ? value : null;
    }

    function decimal(s) {
        s = s.replace(/\s*([.,])\s*/g, '$1');
        if (/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(s)) return s.replace(',', '.').replace(/^\./, '0.');
        if (/^полтор[аы]$/.test(s)) return '1.5';
        var half = s.match(/^(.+) с (половиной|половиною|четвертью)$/);
        if (half) {
            var first = integer(half[1]);
            return first == null ? null : first + (half[2] === 'четвертью' ? '.25' : '.5');
        }
        var fraction = s.match(/^(.+) цел(?:ая|ых|ое) (.+) (десятая|десятых|сотая|сотых|тысячная|тысячных)$/);
        if (fraction) {
            var left = integer(fraction[1]), right = integer(fraction[2]);
            var places = fraction[3].indexOf('десят') === 0 ? 1 : fraction[3].indexOf('сот') === 0 ? 2 : 3;
            return left == null || right == null || String(right).length > places ? null
                : left + '.' + ('000' + right).slice(-places);
        }
        var simpleFraction = s.match(/^(.+) (десятая|десятых|сотая|сотых|тысячная|тысячных)$/);
        if (simpleFraction) return decimal('ноль целых ' + s);
        var point = s.match(/^(.+) (?:точка|запятая) (.+)$/);
        if (point) {
            var whole = integer(point[1]), tail = point[2].split(' ');
            if (whole == null) return null;
            var digits = tail.map(function (w) { return own(ones, w) ? String(ones[w]) : /^\d+$/.test(w) ? w : ''; });
            var remainder = integer(point[2]);
            return digits.every(Boolean) ? whole + '.' + digits.join('') : remainder == null ? null : whole + '.' + remainder;
        }
        var n = integer(s);
        return n == null ? null : String(n);
    }

    function canonical(raw, power) {
        if (raw == null) return null;
        var pieces = raw.split('.'), significant = pieces.join('');
        var point = pieces[0].length + power;
        var str = point <= 0 ? '0.' + '0'.repeat(-point) + significant
            : point >= significant.length ? significant + '0'.repeat(point - significant.length)
                : significant.slice(0, point) + '.' + significant.slice(point);
        str = str.replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
        return Number(str) <= max && str.length <= 18 ? str : null;
    }

    function weight(s) {
        var match = s.match(/^(.+?)\s*(миллиграмм(?:а|ов)?|мг|килограмм(?:а|ов)?|кг|грамм(?:а|ов)?|г)$/);
        // Deliberately require a unit in the voice transcript; the preview uses grams.
        if (!match) return null;
        var unit = match[2];
        var power = /^(?:кг|килограмм)/.test(unit) ? 3 : /^(?:мг|миллиграмм)/.test(unit) ? -3 : 0;
        var result = canonical(decimal(match[1].trim()), power);
        return result && Number(result) > 0 ? result : null;
    }

    function identity(s) {
        var normalized = clean(s).replace(/^(?:т\s*п\s*а|тэ пэ а|станок)\s*/, '').replace(/^номер /, '');
        if (!normalized) return '';
        var ordinal = ordinals.indexOf(normalized);
        if (ordinal >= 0) return String(ordinal + 1);
        var n = integer(normalized);
        if (n != null) return String(n);
        var tokens = normalized.split(' ');
        for (var split = 1; split < tokens.length; split++) {
            var suffix = tokens.slice(split).join(' ');
            var number = integer(suffix);
            if (number != null) return tokens.slice(0, split).join(' ') + ' ' + number;
        }
        return normalized;
    }

    function materialKey(s) {
        return clean(s).replace(/^(?:а б с|а б эс|abs)(?=\s|$)/, 'абс')
            .replace(/^(?:п п|пэ пэ|пэпэ|pp|полипропилен)(?=\s|$)/, 'pp')
            .replace(/^(?:п в х|пэ вэ ха|пэвэхa|пэвэха|pvc)(?=\s|$)/, 'пвх');
    }

    var marker = [
        ['partName', 'название детали|назови деталь'],
        ['weight', 'вес одной детали|вес детали|масса одной детали|масса детали|вес|масса'],
        ['perBox', 'штук в коробке|деталей в коробке|в одной коробке|в коробке|в коробку'],
        ['boxes', 'количество коробок|коробок|коробки|коробка'],
        ['defect', 'бракованных|брак'],
        ['batchPrev', 'партия ранее|раньше в партии|было в партии|партия'],
        ['mat', 'сырье|материал'],
        ['machine', 'тэ пэ а|т п а|тпа|станок|станке'],
        ['part', 'деталь']
    ];
    var fields = ['mat', 'weight', 'perBox', 'boxes', 'defect', 'batchPrev', 'partName'];
    var lex = [ones, teens, tens, hundreds, ranks].reduce(function (a, v) { return a.concat(Object.keys(v)); }, []);
    var nt = '(?:-?\\d+(?:[.,]\\d+)*|' + lex.join('|') + ')';
    var span = nt + '(?: ' + nt + ')*';
    var naturalBoxes = new RegExp('(^| )(' + span + ') (коробок|коробки|коробка)(?= |$)', 'g');
    var marks = new RegExp('(^| )(' + marker.map(function (m) { return m[1]; }).join('|') + ')(?= |$)', 'g');

    function parsed(s, context) {
        var text = clean(String(s || '').replace(/[,.](?=\s+[а-яa-z])/gi, ' | ')).replace(naturalBoxes, function (_, lead, amount, unit, start, whole) {
            var prefix = whole.slice(0, start).trim();
            var tail = whole.slice(start + _.length).trim();
            if (new RegExp('^' + nt + '(?: |$)').test(tail)) return _;
            // The token after an explicit "коробок" is a value, not another postfix amount.
            if (/(?:^| )(?:количество коробок|коробок|коробки|коробка|минус|-)$/.test(prefix)) return _;
            return lead + 'коробок ' + amount;
        }).replace(/(^| )(коробок|коробки|коробка) (\S+(?: \S+)*?) по (?=\S)/g,
            function (_, lead, word, amount) {
                return new RegExp('^' + span + '$').test(amount) ? lead + word + ' ' + amount + ' в коробке ' : _;
            }).replace(/\s*\|\s*/g, ' ');
        var positions = [], match;
        marks.lastIndex = 0;
        while ((match = marks.exec(text))) {
            var key = marker.find(function (m) { return m[1].split('|').indexOf(match[2]) !== -1; })[0];
            positions.push({key: key, start: match.index, after: marks.lastIndex});
        }
        var values = Object.create(null), issues = Object.create(null), blocker = '';
        var prefix = positions.length ? text.slice(0, positions[0].start).trim() : '';
        if (prefix && !/^(?:ну|запиши|запишите|внеси|внесите|добавь|добавьте|пожалуйста|для|на)(?: (?:ну|пожалуйста|для|на|запиши|запишите|внеси|внесите|добавь|добавьте))*$/.test(prefix)) {
            blocker = 'Начните команду с ТПА или названия поля. Проверьте начало распознанного текста.';
        }
        positions.forEach(function (pos, idx) {
            var raw = text.slice(pos.after, positions[idx + 1] ? positions[idx + 1].start : text.length)
                .trim().replace(/(?:^| )и$/, '').trim().replace(/^[, ]+|[, ]+$/g, '');
            var key = pos.key;
            if (key === 'machine' || key === 'part') {
                var wanted = key === 'machine' ? context.machine : context.part;
                var actual = identity(raw), expected = identity(wanted);
                if (key === 'part') {
                    actual = actual.replace(/^деталь /, '');
                    expected = expected.replace(/^деталь /, '');
                }
                if (!actual || actual !== expected) {
                    blocker = key === 'machine' ? 'Проверьте станок в тексте. Голосовой ввод не переключает на другой станок.'
                        : 'Проверьте название детали. Голосовой ввод не переключает на другую деталь.';
                }
                return;
            }
            var value = null;
            if (key === 'mat') {
                var candidates = (context.materials || []).filter(function (m) { return materialKey(m) === materialKey(raw); });
                var exact = candidates.filter(function (m) { return clean(m) === raw; });
                if (exact.length === 1) value = exact[0];
                else if (candidates.length === 1) value = candidates[0];
            } else if (key === 'partName') {
                if (raw && raw.length <= 60) value = raw;
            } else if (key === 'weight') value = weight(raw);
            else {
                var n = integer(raw.replace(/\s*(?:шт(?:ук|уки|ука)?|детал(?:ь|и|ей))$/, '').trim());
                value = n == null ? null : String(n);
            }
            if (own(issues, key)) return;
            if (value == null || (own(values, key) && values[key] !== value)) {
                issues[key] = value == null ? 'Проверьте: «' + (raw || 'значение не услышано') + '»' : 'В тексте два разных значения.';
                delete values[key];
            } else values[key] = value;
        });
        return { values: values, issues: issues, blocker: blocker };
    }

    function review(transcripts, context) {
        var first = parsed(transcripts[0] || '', context);
        // An alternative that gives a different value or target is not a vote to silently choose.
        transcripts.slice(1, 5).forEach(function (text) {
            var other = parsed(text, context);
            if (!first.blocker && other.blocker) first.blocker = 'Распознавание предлагает разные станки или детали. Проверьте текст команды.';
            fields.forEach(function (key) {
                if (!own(first.values, key)) return;
                if ((own(other.values, key) && first.values[key] !== other.values[key]) || own(other.issues, key)) {
                    first.issues[key] = 'Распознавание дало разные варианты. Введите точное значение.';
                    delete first.values[key];
                }
            });
        });
        return first;
    }

    return { review: review };
}));
