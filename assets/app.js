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

  var categories = Array.isArray(window.CATEGORIES) && window.CATEGORIES.length
    ? window.CATEGORIES
    : [{ id: 'juniors', name: 'Инструкции', mark: 'И', kicker: 'учебные материалы', subcategories: [] }];

  var state = {
    category: categories[0].id,
    subcategory: 'all',
    section: 'all',
    type: 'all',
    q: '',
    sort: 'order'
  };

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) {
    return Array.prototype.slice.call((ctx || document).querySelectorAll(sel));
  };

  var categoryById = function (id) {
    for (var i = 0; i < categories.length; i++) {
      if (categories[i].id === id) return categories[i];
    }
    return categories[0];
  };

  var subcategoriesOf = function (cat) {
    return cat && cat.subcategories ? cat.subcategories : [];
  };

  var hasSubcategories = function (cat) {
    return subcategoriesOf(cat).length > 0;
  };

  var currentCategory = function () {
    return categoryById(state.category);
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
    var category = params.get('category');
    if (category && categoryById(category) !== categories[0]) {
      state.category = category;
    }
    if (params.get('subcategory')) state.subcategory = params.get('subcategory');
    ['section', 'type', 'sort'].forEach(function (key) {
      if (params.get(key)) state[key] = params.get(key);
    });
    if (params.has('q')) state.q = params.get('q') || '';
    var cat = categoryById(state.category);
    if (state.subcategory !== 'all' && !subcategoriesOf(cat).some(function (sub) { return sub.id === state.subcategory; })) {
      state.subcategory = 'all';
    }
  }

  function writeHash() {
    var params = new URLSearchParams();
    if (state.category !== categories[0].id) params.set('category', state.category);
    if (hasSubcategories(categoryById(state.category)) && state.subcategory !== 'all') {
      params.set('subcategory', state.subcategory);
    }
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

  function buildCategories() {
    var box = $('[data-categories]');
    if (!box) return;
    box.textContent = '';

    categories.forEach(function (cat) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'place';
      btn.dataset.category = cat.id;
      btn.setAttribute('aria-pressed', String(cat.id === state.category));

      var mark = document.createElement('span');
      mark.className = 'place__mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = cat.mark || cat.name.charAt(0);

      var text = document.createElement('span');
      text.className = 'place__text';

      var name = document.createElement('span');
      name.className = 'place__name';
      name.textContent = cat.name;

      var meta = document.createElement('span');
      meta.className = 'place__meta';

      if (hasSubcategories(cat)) {
        var guides = cat.subcategories.reduce(function (sum, sub) {
          return sum + (sub.pages || []).length;
        }, 0);
        meta.textContent = guides + ' ' + plural(guides, 'руководство', 'руководства', 'руководств') +
          ' · ' + cat.subcategories.map(function (sub) { return sub.name; }).join(', ');
      } else {
        var files = source ? source.length : 0;
        meta.textContent = files + ' ' + plural(files, 'файл', 'файла', 'файлов') + ' · ' + (cat.metaNote || cat.kicker || '');
      }

      text.appendChild(name);
      text.appendChild(meta);
      btn.appendChild(mark);
      btn.appendChild(text);
      box.appendChild(btn);
    });
  }

  function buildSubcategories(cat) {
    var box = $('[data-chips="subcategory"]');
    if (!box) return;
    var list = subcategoriesOf(cat);
    box.textContent = '';
    if (!list.length) return;
    box.appendChild(makeChip('Все', 'all', 'subcategory'));
    list.forEach(function (sub) {
      var pages = sub.pages || [];
      box.appendChild(makeChip(sub.name, sub.id, 'subcategory', String(pages.length)));
    });
  }

  function buildFilters(items) {
    buildCategories();
    buildSubcategories(currentCategory());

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

  function pageMatches(page, words) {
    if (!words.length) return true;
    var haystack = norm([
      page.title, page.desc, page.type, (page.tags || []).join(' ')
    ].join(' '));
    return words.every(function (word) { return haystack.indexOf(word) !== -1; });
  }

  function buildPageCard(page) {
    var card = document.createElement('article');
    card.className = 'guide-card';

    var top = document.createElement('div');
    top.className = 'guide-card__top';
    var badge = document.createElement('span');
    badge.className = 'guide-card__type';
    badge.textContent = page.type || 'Руководство';
    top.appendChild(badge);
    if (page.date) {
      var date = document.createElement('span');
      date.className = 'guide-card__date';
      date.textContent = formatDate(page.date);
      top.appendChild(date);
    }

    var title = document.createElement('h3');
    title.className = 'guide-card__title';
    title.textContent = page.title;

    var desc = document.createElement('p');
    desc.className = 'guide-card__desc';
    desc.textContent = page.desc;

    var tags = document.createElement('ul');
    tags.className = 'tag-list';
    (page.tags || []).forEach(function (tag) {
      var li = document.createElement('li');
      li.textContent = tag;
      tags.appendChild(li);
    });

    var link = document.createElement('a');
    link.className = 'btn guide-card__open';
    link.href = encodeURI(page.url);
    link.target = '_blank';
    link.rel = 'noopener';
    link.innerHTML = '<span>Открыть руководство</span>' +
      '<svg viewBox="0 0 16 16" aria-hidden="true" width="13" height="13">' +
      '<path d="M3.5 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" ' +
      'stroke-linecap="round" stroke-linejoin="round"/></svg>';

    card.appendChild(top);
    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(tags);
    card.appendChild(link);
    return card;
  }

  function buildSubgroup(sub, pages) {
    var group = document.createElement('section');
    group.className = 'group group--plain';
    group.setAttribute('aria-labelledby', 'sub-' + sub.id);

    if (sub.kicker) {
      var kicker = document.createElement('p');
      kicker.className = 'group__kicker';
      kicker.textContent = sub.kicker;
      group.appendChild(kicker);
    }

    var head = document.createElement('div');
    head.className = 'group__head';

    var title = document.createElement('h2');
    title.className = 'group__title';
    title.id = 'sub-' + sub.id;
    title.textContent = sub.name;

    var count = document.createElement('span');
    count.className = 'group__count';
    var noun = pages[0] && pages[0].type === 'Руководство'
      ? ['руководство', 'руководства', 'руководств']
      : ['материал', 'материала', 'материалов'];
    count.textContent = pages.length + ' ' + plural(pages.length, noun[0], noun[1], noun[2]);

    head.appendChild(title);
    head.appendChild(count);

    var list = document.createElement('div');
    list.className = 'guide-cards';
    pages.forEach(function (page) { list.appendChild(buildPageCard(page)); });

    group.appendChild(head);
    group.appendChild(list);
    return group;
  }

  var noteOpen = false;

  function render() {
    var box = $('[data-list]');
    if (!box) return;

    var cat = currentCategory();
    var withSub = hasSubcategories(cat);

    var sectionGroup = $('[data-section-group]');
    if (sectionGroup) sectionGroup.hidden = withSub;
    var typeGroup = $('[data-type-group]');
    if (typeGroup) typeGroup.hidden = withSub;
    var subGroup = $('[data-subcategory-group]');
    if (subGroup) subGroup.hidden = !withSub;
    var sortGroup = $('[data-sort-group]');
    if (sortGroup) sortGroup.hidden = withSub;
    var search = $('[data-search]');
    if (search) search.placeholder = withSub ? 'Поиск: отчёт, ГОСТ, практика…' : 'Поиск: SRV1, мост, scp…';

    var words = norm(state.q) ? norm(state.q).split(' ') : [];
    var visible = 0;
    var total = 0;

    box.textContent = '';

    if (withSub) {
      var subs = subcategoriesOf(cat);
      var selected = state.subcategory === 'all'
        ? subs
        : subs.filter(function (sub) { return sub.id === state.subcategory; });
      total = selected.reduce(function (sum, sub) { return sum + (sub.pages || []).length; }, 0);
      selected.forEach(function (sub) {
        var pages = (sub.pages || []).filter(function (page) { return pageMatches(page, words); });
        if (!pages.length) return;
        visible += pages.length;
        box.appendChild(buildSubgroup(sub, pages));
      });
    } else {
      if (!source) return;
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
      total = source.length;
      items.sort(SORTS[state.sort] || SORTS.order);
      visible = items.length;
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
    }

    activeChips().forEach(function (btn) {
      var kind = btn.dataset.filter;
      btn.setAttribute('aria-pressed', String(String(state[kind]) === String(btn.dataset.value)));
    });
    $$('.place[data-category]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.dataset.category === state.category));
    });

    var active = (withSub && state.subcategory !== 'all') ||
      state.section !== 'all' || state.type !== 'all' || !!state.q;
    var status = $('[data-status]');
    if (status) {
      status.textContent = visible
        ? (active ? 'Найдено: ' : 'Показано: ') + visible + ' из ' + total
        : 'Под эти условия ничего не подошло';
    }

    var empty = $('[data-empty]');
    if (empty) {
      empty.hidden = visible !== 0;
      var emptyText = empty.querySelector('.empty__text');
      if (emptyText) {
        if (withSub) {
          emptyText.textContent = 'В этой категории нет материалов под эти условия. Снимите поиск или выберите другую подкатегорию.';
        } else {
          emptyText.textContent = 'Попробуйте другой запрос или снимите фильтры — в каталоге ' +
            source.length + ' ' + plural(source.length, 'файл', 'файла', 'файлов') + '.';
        }
      }
      var emptyReset = empty.querySelector('[data-reset]');
      if (emptyReset) emptyReset.textContent = withSub ? 'Сбросить фильтры' : 'Показать все файлы';
    }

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
    categories.forEach(function (cat) {
      subcategoriesOf(cat).forEach(function (sub) {
        (sub.pages || []).forEach(function (page) {
          if (page.date && String(page.date) > latest) latest = String(page.date);
        });
      });
    });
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
    state = {
      category: state.category,
      subcategory: 'all',
      section: 'all',
      type: 'all',
      q: '',
      sort: 'order'
    };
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

    var categoryBtn = target.closest('.place[data-category]');
    if (categoryBtn) {
      var catId = categoryBtn.dataset.category;
      if (catId !== state.category) {
        state.category = catId;
        var cat = categoryById(catId);
        state.subcategory = 'all';
        state.section = 'all';
        state.type = 'all';
        state.sort = 'order';
        var sort = $('[data-sort]');
        if (sort) sort.value = 'order';
        buildSubcategories(cat);
      }
      writeHash();
      render();
      return;
    }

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
    state = {
      category: categories[0].id,
      subcategory: 'all',
      section: 'all',
      type: 'all',
      q: '',
      sort: 'order'
    };
    readHash();
    buildSubcategories(currentCategory());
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
