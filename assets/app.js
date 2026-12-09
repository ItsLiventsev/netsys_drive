/* netsys_drive — поиск, фильтры и сборка списка.
 *
 * Данные лежат в data/files.js (window.FILES): обычный массив, который можно
 * править руками. Скрипт только показывает — ничего не скачивает, кроме миниатюр
 * и самих PDF по клику.
 *
 * Состояние фильтра живёт в адресе (#section=…&type=…&q=…&sort=…),
 * чтобы ссылку на подборку можно было отправить студенту.
 *
 * Контракт разметки:
 *   [data-chips="section|type"] — контейнеры групп переключателей;
 *   [data-search]  — поле поиска, [data-clear] — очистка;
 *   [data-sort]    — выпадающий список порядка;
 *   [data-list]    — сюда собираются разделы и строки;
 *   [data-status]  — строка «Найдено: N»;
 *   [data-empty]   — заглушка при нулевом результате;
 *   [data-reset]   — снять все фильтры;
 *   [data-count]   — счётчики в шапке и вступлении.
 */
(function () {
  'use strict';

  var root = document.querySelector('[data-app]');
  if (!root) return;

  var source = Array.isArray(window.FILES) ? window.FILES : null;

  var state = { section: 'all', type: 'all', q: '', sort: 'order' };

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) {
    return Array.prototype.slice.call((ctx || document).querySelectorAll(sel));
  };

  var norm = function (text) {
    return String(text == null ? '' : text)
      .toLocaleLowerCase('ru-RU')
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ')
      .trim();
  };

  var plural = function (n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  };

  var formatSize = function (bytes) {
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(1).replace('.', ',') + ' МБ';
    return Math.max(1, Math.round(bytes / 1024)) + ' КБ';
  };

  var MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

  var formatDate = function (iso) {
    var parts = String(iso).split('-');
    if (parts.length !== 3) return iso;
    var month = MONTHS[Number(parts[1]) - 1] || '';
    return Number(parts[2]) + ' ' + month + ' ' + parts[0];
  };

  /* «По программе»: сначала раздел, потом буква шага. Числа сравниваются
     как числа, поэтому 10 не встанет между 1 и 2. */
  var byOrder = function (a, b) {
    if (a.section !== b.section) return a.section - b.section;
    if (a.num !== b.num) return String(a.num).localeCompare(String(b.num), 'ru', { numeric: true });
    return String(a.letter).localeCompare(String(b.letter), 'ru');
  };

  var SORTS = {
    order: byOrder,
    date: function (a, b) {
      return a.date === b.date ? byOrder(a, b) : String(b.date).localeCompare(String(a.date));
    },
    size: function (a, b) { return b.size - a.size || byOrder(a, b); },
    title: function (a, b) { return a.title.localeCompare(b.title, 'ru'); }
  };

  /* ---------- Адрес ---------- */

  function readHash() {
    var raw = location.hash.replace(/^#/, '');
    if (!raw) return;
    var params = new URLSearchParams(raw);
    ['section', 'type', 'sort'].forEach(function (key) {
      if (params.get(key)) state[key] = params.get(key);
    });
    if (params.has('q')) state.q = params.get('q') || '';
  }

  function writeHash() {
    var params = new URLSearchParams();
    if (state.section !== 'all') params.set('section', state.section);
    if (state.type !== 'all') params.set('type', state.type);
    if (state.q) params.set('q', state.q);
    if (state.sort !== 'order') params.set('sort', state.sort);
    var next = params.toString() ? '#' + params.toString() : location.pathname + location.search;
    history.replaceState(null, '', next);
  }

  /* ---------- Переключатели ---------- */

  var activeChips = function () {
    return $$('.chip[data-filter]');
  };

  function makeChip(label, value, kind, hint) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.filter = kind;
    btn.dataset.value = value;
    btn.textContent = label;
    if (hint) {
      var count = document.createElement('span');
      count.className = 'chip__count';
      count.textContent = hint;
      btn.appendChild(count);
      btn.dataset.count = hint;
    }
    return btn;
  }

  function buildFilters(items) {
    var types = {};

    items.forEach(function (item) {
      types[item.type] = (types[item.type] || 0) + 1;
    });

    var sectionSelect = $('[data-section]');
    if (sectionSelect) {
      sectionSelect.textContent = '';
      var all = document.createElement('option');
      all.value = 'all';
      all.textContent = 'Все разделы · ' + items.length;
      sectionSelect.appendChild(all);
      var seen = {};
      items.slice().sort(byOrder).forEach(function (item) {
        if (seen[item.section]) return;
        seen[item.section] = true;
        var total = items.filter(function (other) { return other.section === item.section; }).length;
        var option = document.createElement('option');
        option.value = String(item.section);
        option.textContent = item.section + '. ' + (item.sectionShort || item.sectionTitle) + ' · ' + total;
        sectionSelect.appendChild(option);
      });
      sectionSelect.value = String(state.section);
    }

    var typeBox = $('[data-chips="type"]');
    if (typeBox) {
      typeBox.textContent = '';
      typeBox.appendChild(makeChip('Все форматы', 'all', 'type'));
      Object.keys(types).forEach(function (type) {
        typeBox.appendChild(makeChip(type, type, 'type', String(types[type])));
      });
    }
  }

  /* ---------- Строка файла ---------- */

  function docNumber(item) {
    return String(item.num) + (item.letter || '');
  }

  function buildRow(item) {
    var li = document.createElement('li');
    li.className = 'row';

    var link = document.createElement('a');
    link.className = 'row__link';
    link.href = encodeURI(item.file);
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('aria-label', item.title + ' — ' + item.type + ', ' + item.pages + ' стр., открыть в новой вкладке');

    var index = document.createElement('span');
    index.className = 'row__num';
    index.setAttribute('aria-hidden', 'true');
    index.textContent = docNumber(item);

    var thumb = document.createElement('span');
    thumb.className = 'row__thumb';
    var img = document.createElement('img');
    img.src = item.cover;
    img.alt = '';
    img.decoding = 'async';
    img.width = 72;
    img.height = 96;
    thumb.appendChild(img);
    var badge = document.createElement('span');
    badge.className = 'row__type';
    badge.textContent = item.type;
    thumb.appendChild(badge);

    var body = document.createElement('span');
    body.className = 'row__body';

    var title = document.createElement('span');
    title.className = 'row__title';
    title.textContent = item.title;

    var desc = document.createElement('span');
    desc.className = 'row__desc';
    desc.textContent = item.desc;

    var meta = document.createElement('span');
    meta.className = 'row__meta';

    var part = document.createElement('span');
    part.className = 'row__part';

    part.textContent = 'Раздел ' + item.section + (item.letter ? ' · шаг ' + item.letter : '');

    [
      item.pages + ' ' + plural(item.pages, 'страница', 'страницы', 'страниц'),
      formatSize(item.size),
      formatDate(item.date)
    ].forEach(function (text) {
      var el = document.createElement('span');
      el.textContent = text;
      meta.appendChild(el);
    });

    body.appendChild(title);
    body.appendChild(desc);
    body.appendChild(part);
    body.appendChild(meta);

    var action = document.createElement('span');
    action.className = 'row__open';
    action.innerHTML =
      '<span>Открыть</span>' +
      '<svg viewBox="0 0 16 16" aria-hidden="true" width="13" height="13">' +
      '<path d="M3.5 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" ' +
      'stroke-linecap="round" stroke-linejoin="round"/></svg>';

    link.appendChild(index);
    link.appendChild(thumb);
    link.appendChild(body);
    link.appendChild(action);
    li.appendChild(link);
    return li;
  }

  /* ---------- Сборка списка ---------- */

  function noteTemplate(id) {
    var node = document.getElementById(id);
    return node && node.tagName === 'TEMPLATE' ? node : null;
  }

  function buildGroup(section, items) {
    var group = document.createElement('section');
    group.className = 'group';
    group.setAttribute('aria-labelledby', 'sec-' + section);

    var head = document.createElement('div');
    head.className = 'group__head';

    var num = document.createElement('span');
    num.className = 'group__num';
    num.textContent = section;

    var title = document.createElement('h2');
    title.className = 'group__title';
    title.id = 'sec-' + section;
    title.textContent = items[0].sectionTitle;

    var count = document.createElement('span');
    count.className = 'group__count';
    count.textContent = items.length + ' ' + plural(items.length, 'файл', 'файла', 'файлов');

    head.appendChild(num);
    head.appendChild(title);
    head.appendChild(count);

    var list = document.createElement('ul');
    list.className = 'rows';
    items.forEach(function (item) { list.appendChild(buildRow(item)); });

    group.appendChild(head);
    group.appendChild(list);
    return group;
  }

  var noteOpen = false;

  function render() {
    var box = $('[data-list]');
    if (!box || !source) return;

    var words = norm(state.q) ? norm(state.q).split(' ') : [];

    var items = source.filter(function (item) {
      if (state.section !== 'all' && String(item.section) !== String(state.section)) return false;
      if (state.type !== 'all' && item.type !== state.type) return false;
      if (!words.length) return true;
      var haystack = norm([
        item.title, item.desc, item.sectionTitle, item.place, item.type,
        item.num + (item.letter || ''), item.tags.join(' '), item.file
      ].join(' '));
      return words.every(function (word) { return haystack.indexOf(word) !== -1; });
    });

    items.sort(SORTS[state.sort] || SORTS.order);

    box.textContent = '';
    var groups = {};
    var order = [];
    items.forEach(function (item) {
      var key = String(item.section);
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(item);
    });
    order.forEach(function (section) {
      box.appendChild(buildGroup(section, groups[section]));
      if (Number(section) === 5 && noteTemplate('note-5-6')) {
        box.appendChild(noteTemplate('note-5-6').content.cloneNode(true));
      }
    });

    box.querySelectorAll('[data-note]').forEach(function (details) {
      details.open = noteOpen;
    });

    activeChips().forEach(function (btn) {
      var kind = btn.dataset.filter;
      btn.setAttribute('aria-pressed', String(String(state[kind]) === String(btn.dataset.value)));
    });

    var active = state.section !== 'all' || state.type !== 'all' || !!state.q;
    var status = $('[data-status]');
    if (status) {
      status.textContent = items.length
        ? (active ? 'Найдено: ' : 'Показано: ') + items.length + ' из ' + source.length
        : 'Под эти условия ничего не подошло';
    }

    var empty = $('[data-empty]');
    if (empty) empty.hidden = items.length !== 0;

    var reset = $('[data-reset]');
    if (reset) reset.hidden = !active;

    var clear = $('[data-clear]');
    if (clear) clear.hidden = !state.q;

    updateCounts();
  }

  function updateCounts() {
    if (!source) return;
    var latest = source.reduce(function (max, item) {
      return !max || String(item.date) > max ? String(item.date) : max;
    }, '');
    $$('[data-updated]').forEach(function (el) {
      if (latest) el.textContent = formatDate(latest);
    });
    var pages = source.reduce(function (sum, item) { return sum + item.pages; }, 0);
    var bytes = source.reduce(function (sum, item) { return sum + item.size; }, 0);
    $$('[data-count="files"]').forEach(function (el) { el.textContent = String(source.length); });
    $$('[data-count-word]').forEach(function (el) {
      el.textContent = plural(source.length, 'файл', 'файла', 'файлов');
    });
    $$('[data-count="pages"]').forEach(function (el) { el.textContent = String(pages); });
    $$('[data-count="size"]').forEach(function (el) {
      el.textContent = (bytes / 1048576).toFixed(1).replace('.', ',') + ' МБ';
    });
  }

  function resetAll() {
    state = { section: 'all', type: 'all', q: '', sort: 'order' };
    var input = $('[data-search]');
    if (input) input.value = '';
    var sort = $('[data-sort]');
    if (sort) sort.value = 'order';
    var sections = $('[data-section]');
    if (sections) sections.value = 'all';
    writeHash();
    render();
  }

  /* ---------- События ---------- */

  document.addEventListener('click', function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    var chip = target.closest('.chip[data-filter]');
    if (chip) {
      state[chip.dataset.filter] = chip.dataset.value;
      writeHash();
      render();
      return;
    }

    if (target.closest('[data-reset]')) { resetAll(); return; }

    if (target.closest('[data-clear]')) {
      var input = $('[data-search]');
      if (input) { input.value = ''; state.q = ''; writeHash(); render(); input.focus(); }
    }
  });

  var search = $('[data-search]');
  if (search) {
    search.value = state.q;
    search.addEventListener('input', function () {
      state.q = search.value;
      writeHash();
      render();
    });
  }

  var sectionSelect = $('[data-section]');
  if (sectionSelect) {
    sectionSelect.addEventListener('change', function () {
      state.section = sectionSelect.value;
      writeHash();
      render();
    });
  }

  var sort = $('[data-sort]');
  if (sort) {
    sort.addEventListener('change', function () {
      state.sort = sort.value;
      writeHash();
      render();
    });
  }

  document.addEventListener('toggle', function (event) {
    var target = event.target;
    if (target instanceof Element && target.hasAttribute('data-note')) {
      noteOpen = target.open;
    }
  }, true);

  document.addEventListener('keydown', function (event) {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    var tag = (event.target && event.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!search) return;
    event.preventDefault();
    search.focus();
    search.select();
  });

  window.addEventListener('hashchange', function () {
    state = { section: 'all', type: 'all', q: '', sort: 'order' };
    readHash();
    if (search) search.value = state.q;
    if (sort) sort.value = state.sort;
    if (sectionSelect) sectionSelect.value = String(state.section);
    render();
  });

  /* ---------- Старт ---------- */

  readHash();
  if (sort) sort.value = state.sort;

  if (!source || !source.length) {
    var loading = $('[data-loading]');
    if (loading) {
      loading.hidden = false;
      loading.textContent = 'Список файлов не найден (data/files.js). Проверьте, что файл лежит рядом со страницей.';
    }
    return;
  }

  buildFilters(source);
  render();
})();
