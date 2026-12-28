import React, { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Logo, useIsMobile } from './Header.tsx'
import { Relic } from './Relic.tsx'
import { MAX_ARCHIVE_MB } from './api.ts'
import './public.css'
import './about.css'
import './guide.css'

// Инструкция для тех, у кого нет сайта события. Требования к архиву сверены с формой заявки (Propose.tsx)
// и проверкой на сервере (backend/internal/modules/sites/archive.go, CSP sandbox в Caddyfile).
const READ_MIN = 12

type Block =
  | { p: string }
  | { list: string[] }
  | { prompt: string; label?: string }
  | { pair: [string, string]; labels?: [string, string] }
  | { chain: string[] }

const STEPS: { title: string; short: string; blocks: Block[] }[] = [
  {
    title: 'Выберите вопрос, а не тему',
    short: 'Вопрос',
    blocks: [
      { p: 'Событие на карте связано с местом и датой. Поэтому сайт должен отвечать на один вопрос о нём, а не пересказывать всю эпоху. "Бородино" - широкая тема, о которой пишут книги. "Почему Кутузов решил дать сражение у Бородино в 1812 году?" - вопрос, на который можно ответить на одной странице.' },
      { chain: ['кто или что', 'где', 'когда', 'почему или как'] },
      { p: 'Проверьте свой вопрос по этой формуле. Если в нём нет места или времени, он, скорее всего, слишком широкий. Запишите вопрос: ответ на него станет последним разделом сайта.' },
      { pair: ['Отмена крепостного права', 'Как Манифест 1861 года изменил жизнь крестьян Тверской губернии?'], labels: ['Тема', 'Вопрос'] },
    ],
  },
  {
    title: 'Найдите факты и источники',
    short: 'Источники',
    blocks: [
      { p: 'AI не является историческим источником. Он может ошибаться в датах, путать имена и ссылаться на книги, которых не существует. Используйте его, чтобы подобрать поисковые запросы или разобраться в сложном тексте. Но каждый факт для сайта проверяйте по источникам, которые существуют независимо от AI.' },
      { list: [
        'Хорошие источники: материалы музеев, архивов, библиотек и университетов, энциклопедии, научные статьи, книги, цифровые коллекции документов и газет.',
        'Используйте с осторожностью: Википедию как отправную точку для поиска источников по ссылкам в конце статьи, научно-популярные статьи с указанным автором.',
        'Не подходят: ролики из соцсетей, посты без автора, картинки из поиска без сведений об их происхождении, ответы AI.',
      ] },
      { p: 'Нужно не меньше трёх хороших источников. Каждую ключевую дату, имя и цифру проверьте хотя бы по двум независимым источникам. Если вы нашли документ, газету, письмо или фотографию той эпохи, используйте и их.' },
      { p: 'Записывайте источник так, чтобы другой человек смог его найти: автор или организация, название, ссылка. Например: Государственный Эрмитаж. Коллекция гравюр XVIII века. Адрес страницы.' },
    ],
  },
  {
    title: 'Соберите структуру на бумаге',
    short: 'Структура',
    blocks: [
      { p: 'Прежде чем писать код, решите, в каком порядке читатель узнает историю. Можно взять за основу схему из 5-6 разделов:' },
      { chain: ['первый экран: вопрос, место, дата', 'контекст и значение события', '2-3 основных блока', 'вывод'] },
      { p: 'После вывода разместите список источников. Для каждого раздела запишите одним предложением, о чём он будет. Если два раздела рассказывают об одном и том же, объедините их. Если раздел не помогает ответить на главный вопрос, уберите его. В выводе прямо ответьте на свой вопрос. Начните его фразой "На основании изученных источников я прихожу к выводу, что...".' },
    ],
  },
  {
    title: 'Придумайте, как сайт будет выглядеть',
    short: 'Облик',
    blocks: [
      { p: 'Шаблона нет намеренно. Если попросить AI "сделай сайт про Бородино", он может предложить привычный набор: огромный заголовок на градиенте, три одинаковые карточки и подвал. Модератор видит такие сайты десятками, а на карте они сливаются в один.' },
      { p: 'Отталкивайтесь от события. Как выглядели мундиры, газетная бумага или карта кампании? Каким шрифтом набран документ эпохи? Запишите три-четыре слова, которые передают настроение, выберите два-три цвета и один-два шрифта. Это и будет основой оформления.' },
      { p: 'Попросите AI предложить несколько разных вариантов. Выберите тот, который вам ближе, или объедините идеи:' },
      { prompt: 'Мой сайт отвечает на вопрос: почему Кутузов решил дать сражение у Бородино в 1812 году. Предложи три непохожих варианта оформления: цвета с HEX-кодами, шрифты из Google Fonts и устройство первого экрана. Не предлагай градиенты и одинаковые карточки. Код пока не пиши.' },
    ],
  },
  {
    title: 'Сделайте первую версию с AI',
    short: 'Первая версия',
    blocks: [
      { p: 'Вам понадобятся браузер, любой чат с AI и текстовый редактор. Подойдёт Блокнот, хотя в VS Code работать удобнее. Создайте папку сайта, а в ней файл index.html. Включите показ расширений файлов, иначе можно случайно получить index.html.txt: браузер откроет его как текст.' },
      { p: 'Передайте AI всё, что уже решили:' },
      { prompt: 'Сделай одну страницу index.html. Вопрос сайта: [ваш вопрос]. Разделы: [список из шага 3]. Факты для каждого раздела: [ваши заметки с источниками]. Оформление: [цвета и шрифты из шага 4]. Стили и скрипты внутри файла, без сборщиков и серверного кода. Страница должна открываться двойным щелчком и нормально читаться на телефоне. Не добавляй фактов, которых нет в моём списке.' },
      { p: 'Сохраните полученный код в index.html и откройте файл в браузере. Перед каждой крупной правкой делайте копию папки сайта и добавляйте дату к её названию. Если после правки сайт перестанет работать, вы сможете вернуться к сохранённой версии.' },
    ],
  },
  {
    title: 'Правьте точечно и проверяйте за AI',
    short: 'Правки',
    blocks: [
      { p: 'Просите AI вносить по одной правке за раз. В запросе укажите, что есть сейчас, что нужно изменить, что нельзя трогать и какой ответ вы хотите получить.' },
      { pair: ['Сделай первый экран красивее.', 'У меня есть блок первого экрана. Увеличь отступ сверху и снизу. Текст, цвета и шрифты не трогай. Покажи только изменённый кусок кода.'], labels: ['Плохо', 'Хорошо'] },
      { p: 'После каждой правки сверяйте даты, имена и цифры со своими заметками: переписывая страницу, AI может изменить и факты. Научитесь сами менять заголовок, дату, цвет и подпись. Найдите нужное место поиском по файлу (Ctrl+F) и поправьте его вручную. Если AI не может исправить ошибку с третьей попытки, вернитесь к сохранённой копии и сформулируйте запрос иначе.' },
      { p: 'Когда страница будет готова, попросите AI найти слабые места: где текст плохо читается, где не хватает контраста, что ломается на узком экране, какие фразы ничего не сообщают. Решать, что исправлять, будете вы.' },
    ],
  },
  {
    title: 'Напишите текст и подберите изображения',
    short: 'Текст и картинки',
    blocks: [
      { p: 'Первый вариант текста напишите сами. Потом AI может помочь сократить его или поправить стиль, но не должен добавлять новые факты. Сравните:' },
      { pair: [
        'Важно отметить, что путешествие Петра I в Европу сыграло огромную роль в истории России.',
        'В 1697 году Пётр I поехал в Европу под именем урядника Петра Михайлова и работал плотником на верфи в Голландии.',
      ], labels: ['Вода', 'Конкретика'] },
      { p: 'Изображение должно помогать понять событие. Для каждой картинки сформулируйте одной фразой, что она объясняет. Если ответа нет, картинка не нужна. Ищите изображения в Wikimedia Commons, коллекциях музеев, архивов и библиотек. Подписывайте каждое: что изображено и откуда оно взято. Картинку, созданную AI, обозначьте как иллюстрацию, а не как историческую фотографию.' },
      { p: `Уменьшите фотографии примерно до 1600 пикселей по ширине. Видео в архив не кладите: весь сайт должен уложиться в ${MAX_ARCHIVE_MB} МБ.` },
    ],
  },
  {
    title: 'Проверьте и соберите архив',
    short: 'Архив',
    blocks: [
      { p: 'Откройте сайт на телефоне. Страница не должна прокручиваться вбок, текст должен читаться без увеличения, а картинки - помещаться на экране. Затем покажите сайт другому человеку и попросите его назвать конкретные места, где возникла проблема или что-то осталось непонятным.' },
      { p: 'Сайт публикуется из вашего архива. Сервер принимает файлы при следующих условиях:' },
      { list: [
        `Архив в формате ZIP, не RAR и не 7z. Размер - до ${MAX_ARCHIVE_MB} МБ.`,
        'index.html лежит в корне архива. Выделите файлы внутри папки сайта и сожмите их, а не саму папку.',
        'Пути к файлам относительные: images/map.jpg, а не C:\\Users\\... или file:///.',
        'Имена файлов написаны латиницей, без пробелов. Регистр важен: Photo.JPG и photo.jpg для сервера разные файлы.',
        'В архиве только статические файлы: HTML, CSS, JavaScript, изображения и шрифты. PHP, Python, exe и другие исполняемые файлы сервер отклонит.',
      ] },
      { p: 'Напоследок распакуйте архив в новую пустую папку и откройте index.html оттуда. Если страница работает и все файлы на месте, архив собран правильно.' },
    ],
  },
]

const CHECKS = [
  'Сайт отвечает на один вопрос о событии, у которого есть место и время',
  'Есть раздел "Вывод" с прямым ответом на вопрос',
  'Использовано не меньше трёх хороших источников, AI среди них нет',
  'Даты, имена и цифры сверены с источниками после последней правки AI',
  'У каждого изображения есть подпись с указанием источника',
  'Оформление связано с событием, а не взято у AI по умолчанию',
  'На телефоне нет прокрутки вбок, текст читается',
  `ZIP весит не больше ${MAX_ARCHIVE_MB} МБ, index.html лежит в корне, имена файлов написаны латиницей`,
  'Сайт открывается после распаковки архива в новую папку',
]

const WHAT = [
  ['Один вопрос', 'о конкретном событии с местом и датой'],
  ['4-6 разделов', 'от первого экрана до вывода'],
  ['Не меньше трёх источников', 'проверяемых, без ответов AI'],
  ['Свой облик', 'связанный с эпохой и событием'],
]

const Tag: React.FC<{ children: string }> = ({ children }) => (
  <div className="pm-about-tag"><span>{children}</span><i /></div>
)

const Check: React.FC = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
)

const BlockView: React.FC<{ b: Block }> = ({ b }) => {
  if ('p' in b) return <p>{b.p}</p>
  if ('list' in b) return <ul className="pm-guide-list">{b.list.map(t => <li key={t}>{t}</li>)}</ul>
  if ('prompt' in b) return (
    <div className="pm-guide-prompt">
      <span className="pm-label">{b.label ?? 'Запрос к AI'}</span>
      <p>{b.prompt}</p>
    </div>
  )
  if ('chain' in b) return (
    <div className="pm-guide-chain">
      {b.chain.map((t, i) => <React.Fragment key={t}>{i > 0 && <i aria-hidden="true" />}<span>{t}</span></React.Fragment>)}
    </div>
  )
  const [bad, good] = b.pair
  const [lb, lg] = b.labels ?? ['Было', 'Стало']
  return (
    <div className="pm-guide-pair">
      <div className="bad"><span className="pm-label">{lb}</span><p>{bad}</p></div>
      <div className="good"><span className="pm-label">{lg}</span><p>{good}</p></div>
    </div>
  )
}

const place = (w: number, h: number) => ({ x: w * 0.5, y: h * 0.5, size: Math.min(w, h) * 0.46 })

export const Guide: React.FC = () => {
  const navigate = useNavigate()
  const mobile = useIsMobile()
  const rootRef = useRef<HTMLDivElement>(null)
  const [progress, setProgress] = useState(0)
  const [active, setActive] = useState(-1)
  const [done, setDone] = useState<boolean[]>(() => CHECKS.map(() => false))
  const propose = () => navigate('/map?propose=1')

  // Прокручивается корень страницы (.pm-about), а не window.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const onScroll = () => {
      const max = root.scrollHeight - root.clientHeight
      setProgress(max > 0 ? Math.min(1, root.scrollTop / max) : 0)
      let cur = -1
      root.querySelectorAll<HTMLElement>('.pm-guide-step').forEach((el, i) => {
        if (el.getBoundingClientRect().top < root.clientHeight * 0.4) cur = i
      })
      setActive(cur)
    }
    onScroll()
    root.addEventListener('scroll', onScroll, { passive: true })
    return () => root.removeEventListener('scroll', onScroll)
  }, [])

  const jump = (e: React.MouseEvent, id: string) => {
    e.preventDefault()
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const left = Math.max(1, Math.round(READ_MIN * (1 - progress)))
  const checked = done.filter(Boolean).length

  return (
    <div ref={rootRef} className="pm-root pm-about pm-guide">
      <div className="pm-guide-progress" aria-hidden="true"><i style={{ transform: `scaleX(${progress})` }} /></div>
      <div role="banner" className="pm-header pm-about-header">
        <Logo short={mobile} onClick={() => navigate('/map')} />
        <div className="pm-about-header-end">
          {mobile
            ? <Link to="/map" className="pm-btn-ghost pm-pill pm-nowrap">К карте</Link>
            : <button type="button" className="pm-btn-ghost pm-pill pm-propose-cta pm-nowrap" onClick={propose}>Предложить событие</button>}
        </div>
      </div>

      <main className="pm-guide-main">
        <section className="pm-guide-hero">
          {!mobile && <div className="pm-guide-relic"><Relic name="basil" layout={place} /></div>}
          <Tag>Инструкция</Tag>
          <h1>Как сделать сайт о событии</h1>
          <p className="pm-guide-lead">
            У каждого события на карте будет своя страница. Её создаёт автор заявки. Уметь программировать не обязательно:
            AI поможет написать код. Вам предстоит решить, о чём расскажет сайт, проверить факты и выбрать оформление.
          </p>
          <div className="pm-guide-meta">
            <span>{READ_MIN} минут чтения</span>
            <span>8 шагов</span>
            <span>браузер, редактор и чат с AI</span>
          </div>
        </section>

        <section className="pm-guide-what">
          <div className="pm-guide-what-side">
            <h2>Какой сайт мы ждём</h2>
            <p>
              Готового шаблона нет. Если все страницы выглядят одинаково, ни одна не запоминается.
              Требований всего четыре, остальное решаете вы.
            </p>
          </div>
          <div className="pm-guide-what-grid">
            {WHAT.map(([b, s]) => (
              <div key={b} className="pm-guide-what-item"><b>{b}</b><span>{s}</span></div>
            ))}
          </div>
        </section>

        <div className="pm-guide-body">
          <nav className="pm-guide-toc" aria-label="Шаги">
            <span className="pm-label">Шаги</span>
            <ol>
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <a href={`#step-${i + 1}`} className={i === active ? 'on' : ''} onClick={e => jump(e, `step-${i + 1}`)}>
                    <b>{String(i + 1).padStart(2, '0')}</b>{s.short}
                  </a>
                </li>
              ))}
              <li><a href="#check" className={active >= STEPS.length ? 'on' : ''} onClick={e => jump(e, 'check')}><b><Check /></b>Перед отправкой</a></li>
            </ol>
            <span className="pm-guide-left">{progress > 0.98 ? 'Дочитано' : `Осталось около ${left} мин`}</span>
          </nav>

          <div className="pm-guide-steps">
            {STEPS.map((s, i) => (
              <section key={s.title} id={`step-${i + 1}`} className={`pm-guide-step${i <= active ? ' passed' : ''}`}>
                <span className="pm-guide-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <div className="pm-guide-step-body">
                  <span className="pm-label">Шаг {i + 1} из {STEPS.length}</span>
                  <h2>{s.title}</h2>
                  {s.blocks.map((b, j) => <BlockView key={j} b={b} />)}
                </div>
              </section>
            ))}

            <section id="check" className="pm-guide-step pm-guide-check">
              <span className="pm-guide-num" aria-hidden="true"><Check /></span>
              <div className="pm-guide-step-body">
                <span className="pm-label">Перед отправкой · {checked} из {CHECKS.length}</span>
                <h2>Проверьте себя</h2>
                <ul className="pm-guide-checks">
                  {CHECKS.map((c, i) => (
                    <li key={c}>
                      <label>
                        <input type="checkbox" id={`guide-check-${i}`} checked={done[i]}
                          onChange={() => setDone(d => d.map((v, k) => (k === i ? !v : v)))} />
                        <span>{c}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <p>
                  После отправки заявку проверит модератор. На почту аккаунта придёт письмо: событие опубликовано со
                  ссылкой на страницу либо отклонено с комментарием о том, что нужно исправить. Исправленный сайт можно отправить заново.
                </p>
              </div>
            </section>
          </div>
        </div>

        <section className="pm-guide-cta">
          <h2>Сайт готов?</h2>
          <p>Приложите ZIP-архив к заявке, поставьте точку на карте и отправьте заявку на проверку.</p>
          <button type="button" className="pm-btn-ghost pm-pill pm-propose-cta" onClick={propose}>Предложить событие</button>
        </section>
      </main>
    </div>
  )
}
