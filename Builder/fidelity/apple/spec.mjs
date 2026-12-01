// What the operator does, section by section. Values are the ones measured on the live page at 1440px.

const INK = 'rgb(29, 29, 31)';
const SNOW = 'rgb(245, 245, 247)';
const BLUE = 'rgb(0, 102, 204)';
const NAVY = 'rgb(1, 15, 62)';
const CLEAR = 'rgba(0, 0, 0, 0)';

// font size, line height (px), weight, letter spacing, colour -> the style values a person would type
export const type = (size, lh, weight, ls, color, extra = {}) => ({
  fontSize: `${size}px`,
  fontWeight: weight,
  lineHeight: +(lh / size).toFixed(4),
  letterSpacing: ls,
  ...(color ? { color } : {}),
  ...extra,
});

// A 980px column centred on the page, the width every Apple text block shares.
const COLUMN = { layout: 'stack', gap: '0', width: '980px', maxWidth: '100%', marginLeft: 'auto', marginRight: 'auto' };

// Deterministic placeholder prose of about `chars` characters, so long legal copy keeps its line count
// without reusing the original wording.
const WORDS = 'sample placeholder text for this legal note describes terms limits dates and eligible items in plain words so the line count matches the original layout without repeating its wording'.split(' ');
export function prose(chars, seed = 0) {
  let out = '';
  for (let i = seed; out.length < chars; i++) out += (out ? ' ' : '') + WORDS[i % WORDS.length];
  return `${out[0].toUpperCase()}${out.slice(1)}.`;
}

const FLAT = { paddingTop: '0', paddingBottom: '0', contentWidth: 'full', gap: '0' };

export async function header(op, k) {
  await op.pick('Navbar');
  await op.remove();
  const INKY = 'rgba(0, 0, 0, 0.8)';
  const link = { fontSize: '12px', fontWeight: 400, lineHeight: 1, letterSpacing: '-0.12px', color: INKY, minHeight: '44px' };
  await k.put({
    pick: 'Site header (all pages)',
    b: { bgColor: 'rgba(245, 245, 247, 0.8)', backdropBlur: 20, backdropSaturate: 180, border: '0', layout: 'row', justify: 'center', align: 'center', height: '48px' },
    d: { height: '44px' },
    kids: [
      { add: 'Heading', name: 'Site title', text: { Text: 'Apple', Level: '1' }, b: { visuallyHidden: true } },
      {
        add: 'Container',
        name: 'Global nav',
        b: { layout: 'row', wrap: false, justify: 'start', align: 'center', gap: '0', width: '100%' },
        d: { width: '996px' },
        kids: [
          { add: 'Icon', name: 'Logo', text: { Icon: 'leaf' }, b: { fontSize: '17px', color: INKY, marginLeft: '16px' }, d: { width: '30px', marginLeft: '0' } },
          {
            add: 'Container',
            name: 'Links',
            b: { hide: true },
            d: { hide: false, layout: 'row', wrap: false, align: 'center', gap: '39.5px', marginLeft: '30px' },
            kids: [
              {
                add: 'Text link',
                name: 'Nav link',
                text: { Label: 'Store' },
                b: link,
                copies: ['Mac', 'iPad', 'iPhone', 'Watch', 'Vision', 'AirPods', 'Home', 'Entertainment', 'Accessories', 'Support'].map((Label) => ({ text: { Label } })),
              },
            ],
          },
          { add: 'Icon', name: 'Search', text: { Icon: 'search' }, b: { fontSize: '17px', color: INKY, width: '48px', marginLeft: 'auto' }, d: { fontSize: '14px', width: '31px' } },
          { add: 'Icon', name: 'Bag', text: { Icon: 'shopping-bag' }, b: { fontSize: '17px', color: INKY, width: '48px' }, d: { fontSize: '14px', width: '30px', marginLeft: '22px' } },
          { add: 'Icon', name: 'Menu', text: { Icon: 'menu' }, b: { fontSize: '17px', color: INKY, width: '48px' }, d: { hide: true } },
        ],
      },
    ],
  });
}

export async function ribbon(op, k) {
  await k.put({
    add: 'Section',
    name: 'Ribbon',
    b: { ...FLAT, paddingTop: '16px', paddingBottom: '16px', layout: 'stack', align: 'center' },
    d: { paddingTop: '0', paddingBottom: '0', height: '52px', layout: 'row', wrap: false, justify: 'center', align: 'center', gap: '8px' },
    kids: [
      { add: 'Text', name: 'Ribbon text', text: { Text: 'For every purchase made with a sample payment card this month, we will give a fixed amount to a placeholder charity cause.' }, b: { ...type(14, 20, 400, '-0.224px', INK), maxWidth: '303px' }, d: { maxWidth: 'auto' } },
      // on a phone the link sits on the last line of the text; the builder has no inline link, so it is pulled up over that line
      { add: 'Text link', name: 'Ribbon link', text: { Label: 'Shop' }, b: { ...type(14, 20, 400, '-0.224px', BLUE), alignSelf: 'end', marginRight: '108px', marginTop: '-20px' }, d: { alignSelf: 'auto', marginRight: '0', marginTop: '0' } },
    ],
  });
}

// 14px pills are what every button is on a phone; from Desktop up the hero tiles switch to 17px
const PILL14 = { ...type(14, 18, 400, '-0.224px'), minHeight: '0', radius: '999px', alignSelf: 'center', paddingTop: '9px', paddingBottom: '9px', paddingLeft: '16px', paddingRight: '16px' };
const PRIMARY14 = { ...PILL14, color: '#ffffff', bgColor: 'rgb(0, 113, 227)' };
const OUTLINE14 = { ...PILL14, color: BLUE, bgColor: CLEAR, border: '1px', borderColor: BLUE, paddingTop: '8px', paddingBottom: '8px', paddingLeft: '15px', paddingRight: '15px' };
const BIGPILL = { fontSize: '17px', lineHeight: +(20 / 17).toFixed(4), letterSpacing: '-0.374px', paddingTop: '12px', paddingBottom: '12px', paddingLeft: '22px', paddingRight: '22px' };
const BIGOUTLINE = { ...BIGPILL, paddingTop: '11px', paddingBottom: '11px', paddingLeft: '21px', paddingRight: '21px' };
const TILE = { ...FLAT, align: 'center', marginTop: '12px' };
// the part of a text style that changes between a phone and Desktop
const size = (px, lh, ls) => ({ fontSize: `${px}px`, lineHeight: +(lh / px).toFixed(4), letterSpacing: ls });
const H32 = { ...type(32, 36, 600, '0.064px', INK), textAlign: 'center', textWrap: 'wrap' };
const SUB19 = { ...type(19, 23, 400, '0.228px', INK), textAlign: 'center', maxWidth: 'auto' };

export async function heroTiles(op, k) {
  await k.put({
    add: 'Section',
    name: 'Offer tile',
    b: { ...TILE, bgColor: NAVY, marginTop: '0', height: '500px', paddingTop: '214.5px' },
    d: { height: '692px', paddingTop: '352px' },
    kids: [
      { add: 'Text', name: 'Offer pill', text: { Text: 'Offer ends tonight' }, b: { ...type(17, 20, 600, '-0.374px', 'rgb(210, 210, 215)'), textAlign: 'center' } },
      { add: 'Heading', name: 'Offer headline', text: { Text: 'Last chance to get an Apple Gift Card.' }, b: { ...H32, color: SNOW, maxWidth: '290px', marginTop: '7.5px' }, d: { ...size(56, 60, '-0.28px'), maxWidth: '500px', marginTop: '6px' } },
      { add: 'Text', name: 'Offer subhead', text: { Text: 'Up to $300** back when you complete a sample purchase during this placeholder event window.' }, b: { ...SUB19, color: SNOW, maxWidth: '256px', marginTop: '4px' }, d: { ...size(28, 32, '0.196px'), maxWidth: '640px', marginTop: '6px' } },
      { add: 'Button', name: 'Offer button', text: { Label: 'Shop' }, b: { ...PRIMARY14, marginTop: '11px' }, d: { ...BIGPILL, marginTop: '17px' } },
    ],
  });

  await k.put({
    add: 'Section',
    name: 'Tile',
    b: { ...TILE, bgColor: SNOW, height: '500px', paddingTop: '39px' },
    d: { height: '692px', paddingTop: '56px' },
    kids: [
      { add: 'Heading', name: 'Tile headline', text: { Text: '(RED) Collection' }, b: { ...H32, maxWidth: 'auto' }, d: size(56, 60, '-0.28px') },
      { add: 'Text', name: 'Tile subhead', text: { Text: 'Join us in the fight to end AIDS.' }, b: { ...SUB19, marginTop: '4px' }, d: { ...size(28, 32, '0.196px'), marginTop: '6px' } },
      {
        add: 'Container',
        name: 'Tile buttons',
        b: { layout: 'row', wrap: false, justify: 'center', gap: '15px', marginTop: '11px' },
        d: { gap: '17px', marginTop: '17px' },
        kids: [
          { add: 'Button', name: 'Tile primary', text: { Label: 'Learn more' }, b: PRIMARY14, d: BIGPILL },
          { add: 'Button', name: 'Tile secondary', text: { Label: 'Shop' }, b: OUTLINE14, d: BIGOUTLINE },
        ],
      },
    ],
    copies: [
      {
        name: 'Tile 2',
        inside: {
          'Tile headline': { text: { Text: 'iPhone' } },
          'Tile subhead': { text: { Text: 'Meet the most powerful iPhone lineup ever.' }, b: { maxWidth: '250px' }, d: { maxWidth: 'auto' } },
          'Tile secondary': { text: { Label: 'Shop iPhone' } },
        },
      },
    ],
  });
}

// ---------------------------------------------------------------- promo grid: six tiles from one stamped-out template

const BLUE_ON_DARK = 'rgb(41, 151, 255)';
const WATCH_NAME = { text: { Text: 'Apple Watch Series 12' }, b: { visuallyHidden: true } };

export async function promoGrid(op, k) {
  await k.put({
    add: 'Section',
    name: 'Promo grid',
    b: { ...FLAT, layout: 'grid', columns: 1, gap: '12px', marginTop: '12px' },
    d: { columns: 2, paddingLeft: '12px', paddingRight: '12px' },
    kids: [
      {
        add: 'Container',
        name: 'Promo tile',
        b: { layout: 'stack', gap: '0', align: 'center', justify: 'start', textAlign: 'center', bgColor: '#f5f5f7', color: INK, paddingTop: '39px', paddingBottom: '43px', paddingLeft: '20px', paddingRight: '20px', height: '500px' },
        d: { bgColor: '#e8e8ed', height: '580px', paddingTop: '53px', paddingBottom: '60px' },
        kids: [
          {
            add: 'Container',
            name: 'Promo head',
            b: { gap: '0', align: 'center' },
            kids: [
              { add: 'Container', name: 'Title image', b: { width: '240px', height: '36px', bgColor: 'rgba(0, 0, 0, 0.08)', radius: '8px' }, d: { height: '44px' } },
              { add: 'Heading', name: 'Promo headline', text: { Text: 'MacBook Neo' }, b: { ...type(32, 36, 600, '0.064px'), textWrap: 'wrap' }, d: size(40, 44, '0') },
            ],
          },
          {
            add: 'Container',
            name: 'Promo foot',
            b: { gap: '0', align: 'center', marginTop: '4px' },
            d: { marginTop: '3px' },
            kids: [
              { add: 'Text', name: 'Promo sub', text: { Text: 'Amazing Mac. Surprising price.' }, b: { ...type(19, 23, 400, '0.228px'), maxWidth: '330px' }, d: size(21, 25, '0.231px') },
              {
                add: 'Container',
                name: 'Promo buttons',
                b: { layout: 'row', wrap: false, justify: 'center', gap: '15px', marginTop: '11px' },
                d: { marginTop: '12px' },
                kids: [
                  { add: 'Button', name: 'Promo primary', text: { Label: 'Learn more' }, b: PRIMARY14 },
                  { add: 'Button', name: 'Promo secondary', text: { Label: 'Buy' }, b: { ...OUTLINE14, minWidth: '60px' } },
                ],
              },
            ],
          },
        ],
        variants: [
          {
            root: { b: { bgColor: '#000000', color: SNOW, justify: 'between' }, d: { bgColor: '#000000' } },
            inside: {
              'Title image': { d: { width: '304px' }, b: { bgColor: 'rgba(255, 255, 255, 0.18)' } },
              'Promo headline': WATCH_NAME,
              'Promo sub': { text: { Text: 'The most accurate heart rate sensing in a wearable.' }, b: { maxWidth: '250px' }, d: { maxWidth: '330px' } },
              'Promo secondary': { b: { color: BLUE_ON_DARK, borderColor: BLUE_ON_DARK } },
            },
          },
          {
            root: { b: { bgColor: 'rgb(90, 18, 44)', color: SNOW, justify: 'end' }, d: { bgColor: 'rgb(26, 76, 68)' } },
            inside: {
              'Title image': { remove: true },
              'Promo headline': { text: { Text: 'Gifts they\u2019ll love.' } },
              'Promo sub': { text: { Text: 'Find their perfect match this holiday.' }, b: { maxWidth: '345px' } },
              'Promo primary': { text: { Label: 'Shop gifts' } },
              'Promo secondary': { remove: true },
            },
          },
          { inside: { 'Title image': { remove: true } } },
          {
            root: { d: { bgColor: '#f5f5f7' } },
            inside: {
              'Title image': { remove: true },
              'Promo headline': { text: { Text: 'iPad' } },
              'Promo sub': { text: { Text: 'Placeholder words for a tablet that wrap onto three short lines, just as the original does.' }, b: { maxWidth: '263px' }, d: { maxWidth: '295px' } },
            },
          },
          {
            inside: {
              'Title image': { d: { width: '276px' } },
              'Promo headline': { text: { Text: 'Apple Upgrade' }, b: { visuallyHidden: true } },
              'Promo sub': { text: { Text: 'Love it. Lease it. Upgrade it.' } },
              'Promo secondary': { remove: true },
            },
          },
          {
            root: { d: { bgColor: '#f5f5f7' } },
            inside: {
              'Title image': { d: { width: '200px' } },
              'Promo headline': { text: { Text: 'Apple Card' }, b: { visuallyHidden: true } },
              'Promo sub': { text: { Text: 'Get up to 3% Daily Cash back with every purchase.' }, b: { maxWidth: '290px' } },
              'Promo secondary': { text: { Label: 'Apply now' } },
            },
          },
        ],
      },
    ],
  });
}

// ---------------------------------------------------------------- "Endless entertainment" carousel (no JS: scroll-snap only)

const TRACK = { layout: 'row', wrap: false, gap: '0', overflowX: 'auto', scrollSnap: 'x mandatory', hideScrollbar: true };
const BIG = [
  ['Drama', 'It takes a hero to train one.', '#4a3b2a'],
  ['Comedy', 'Take another swing.', '#2f5d7c'],
  ['Thriller', 'Nothing is what it seems.', '#2d3a4a'],
  ['Sports', 'Every game counts.', '#2a5a3a'],
  ['Action', 'The race starts now.', '#5a2a2a'],
  ['Family', 'A story for everyone.', '#6a5a2a'],
  ['Documentary', 'See the world differently.', '#3a2a5a'],
  ['Sci-Fi', 'The truth lies in the past.', '#2a5a5a'],
];
const SMALL = [
  ['YOASOBI', 'Watch now', '#2b3a67'],
  ['Best Songs of 2026', 'Listen now', '#4a5a66'],
  ['Hello Kitty Island Adventure', 'Play now', '#6a3a86'],
  ['Cycling with Kym', 'Watch now', '#8a2a3a'],
  ['A-List Pop', 'Listen now', '#3a5a7a'],
  ['Madden NFL 27 Arcade Edition', 'Play now', '#1f4a2a'],
  ['Sample Playlist', 'Listen now', '#4a2a6a'],
  ['Sample Film', 'Watch now', '#3a3a3a'],
];

export async function carousel(op, k) {
  const [first, ...rest] = BIG;
  const [sFirst, ...sRest] = SMALL;
  await k.put({
    add: 'Section',
    name: 'Showcase',
    b: { ...FLAT, bgColor: SNOW, marginTop: '12px', paddingTop: '36px' },
    d: { paddingTop: '53px' },
    kids: [
      { add: 'Heading', name: 'Showcase title', text: { Text: 'Endless entertainment.' }, b: { ...type(32, 36, 600, '0.128px', '#000000'), textAlign: 'center', textWrap: 'wrap', maxWidth: 'auto' }, d: size(56, 60, '-0.28px') },
      {
        add: 'Container',
        name: 'Big track',
        b: { ...TRACK, gap: '13px', marginTop: '17px', paddingLeft: '57.5px', paddingRight: '57.5px', scrollPadding: '57.5px' },
        d: { marginTop: '26px', paddingLeft: '255px', paddingRight: '255px', scrollPadding: '255px' },
        kids: [
          {
            add: 'Container',
            name: 'Big card',
            b: { layout: 'stack', gap: '0', justify: 'end', width: '275px', height: '496px', shrink: 0, snapAlign: 'center', bgColor: first[2] },
            d: { width: '930px', height: '523px' },
            kids: [
              {
                add: 'Container',
                name: 'Card info',
                b: { layout: 'stack', align: 'center', gap: '0', textAlign: 'center', paddingBottom: '28px' },
                d: { layout: 'row', wrap: false, gap: '18px', textAlign: 'start', paddingLeft: '56px', paddingBottom: '44px' },
                kids: [
                  // after the text on a phone, before it from Desktop up
                  { add: 'Text', name: 'Card badge', text: { Text: 'Stream now' }, b: { ...type(14, 18, 400, '-0.224px', '#000000'), bgColor: SNOW, radius: '999px', paddingTop: '9px', paddingBottom: '9px', paddingLeft: '16px', paddingRight: '16px', marginTop: '13px', order: 1, maxWidth: 'auto' }, d: { ...BIGPILL, paddingTop: '8px', paddingBottom: '8px', paddingLeft: '14px', paddingRight: '14px', marginTop: '0', marginRight: '8px', order: 0 } },
                  { add: 'Text', name: 'Card genre', text: { Text: first[0] }, b: { ...type(17, 21, 700, '-0.374px', SNOW), maxWidth: 'auto' }, d: size(21, 25, '0.231px') },
                  { add: 'Text', name: 'Card caption', text: { Text: first[1] }, b: { ...type(17, 21, 400, '-0.374px', SNOW), maxWidth: 'auto' }, d: size(21, 25, '0.231px') },
                ],
              },
            ],
            copies: rest.map(([genre, caption, bg]) => ({ b: { bgColor: bg }, inside: { 'Card genre': { text: { Text: genre } }, 'Card caption': { text: { Text: caption } } } })),
          },
        ],
      },
      {
        add: 'Container',
        name: 'Small track',
        b: { ...TRACK, gap: '13px', marginTop: '13px', paddingLeft: '101px', paddingRight: '101px', scrollPadding: '101px' },
        d: { paddingLeft: '82px', paddingRight: '82px', scrollPadding: '82px' },
        kids: [
          {
            add: 'Container',
            name: 'Small card',
            b: { layout: 'stack', gap: '0', justify: 'end', align: 'center', textAlign: 'center', width: '188px', height: '254px', shrink: 0, snapAlign: 'start', paddingBottom: '14px', paddingLeft: '38px', paddingRight: '38px', bgColor: sFirst[2], radius: '18px' },
            d: { layout: 'row', wrap: false, justify: 'between', align: 'end', gap: '10px', textAlign: 'start', width: '417px', height: '234px', paddingTop: '15px', paddingLeft: '19px', paddingRight: '15px' },
            kids: [
              { add: 'Text', name: 'Small title', text: { Text: sFirst[0] }, b: { ...type(12, 16, 600, '-0.12px', SNOW), maxWidth: 'auto', marginBottom: '9px' }, d: { ...size(14, 18, '-0.224px'), marginBottom: '8px' } },
              { add: 'Button', name: 'Small action', text: { Label: sFirst[1] }, b: { ...type(12, 16, 400, '-0.12px', '#000000'), minHeight: '0', radius: '999px', alignSelf: 'center', paddingTop: '3px', paddingBottom: '3px', paddingLeft: '10px', paddingRight: '10px', bgColor: SNOW }, d: { ...size(14, 18, '-0.224px'), alignSelf: 'end', paddingTop: '9px', paddingBottom: '9px', paddingLeft: '16px', paddingRight: '16px' } },
            ],
            copies: sRest.map(([title, action, bg]) => ({ b: { bgColor: bg }, inside: { 'Small title': { text: { Text: title } }, 'Small action': { text: { Label: action } } } })),
          },
        ],
      },
      {
        add: 'Container',
        name: 'Dots',
        b: { layout: 'row', wrap: false, justify: 'center', align: 'center', gap: '16px', height: '44px' },
        d: { gap: '8px', height: '48px' },
        kids: [
          {
            add: 'Container',
            name: 'Dot',
            b: { width: '28px', height: '8px', radius: '999px', bgColor: 'rgba(0, 0, 0, 0.56)', shrink: 0 },
            copies: [{ b: { width: '8px', bgColor: 'rgba(0, 0, 0, 0.24)' } }, ...Array(7).fill({})],
          },
        ],
      },
    ],
  });
}

// ---------------------------------------------------------------- footnotes (page) and footer (shared)

const NOTE = { ...type(12, 16, 400, '-0.12px', 'rgba(0, 0, 0, 0.56)'), maxWidth: 'auto', marginBottom: '9.6px' };
// [characters, indented] for each placeholder footnote. The counts are picked so the same text takes the
// line counts measured on the original at both 1440px (about 176 characters a line) and 390px (about 64)
const NOTES = [[305], [650], [155, true], [220, true], [1060, true], [350], [235], [505], [100], [95], [100]];

export async function footnotes(op, k) {
  const text = ([chars], i) => prose(chars, i * 7);
  await op.none();
  await k.put({
    add: 'Section',
    name: 'Footnotes',
    b: { ...FLAT, bgColor: SNOW, paddingTop: '18px', paddingBottom: '12px', paddingLeft: '16px', paddingRight: '16px' },
    d: { paddingLeft: '22px', paddingRight: '22px' },
    kids: [
      {
        add: 'Container',
        name: 'Footnote column',
        b: COLUMN,
        kids: [
          { add: 'Heading', name: 'Footer heading', text: { Text: 'Footer' }, b: { visuallyHidden: true } },
          {
            add: 'Text',
            name: 'Footnote',
            text: { Text: text(NOTES[0], 0) },
            b: NOTE,
            // a Ctrl+D copy keeps the previous copy's indent, so the indent is only touched where it changes
            copies: NOTES.slice(1).map((note, i) => ({
              text: { Text: text(note, i + 1) },
              ...(!!note[1] !== !!NOTES[i][1] ? { b: { marginLeft: note[1] ? '17px' : '0' } } : {}),
            })),
          },
        ],
      },
    ],
  });
}

const DIRECTORY = [
  [
    ['Shop and Learn', ['Store', 'Mac', 'iPad', 'iPhone', 'Watch', 'Vision', 'AirPods', 'Home', 'AirTag', 'Accessories', 'Gift Cards']],
    ['Apple Wallet', ['Wallet', 'Apple Card', 'Apple Pay', 'Apple Cash']],
  ],
  [
    ['Account', ['Manage Your Apple Account', 'Apple Store Account', 'iCloud.com']],
    ['Entertainment', ['Apple One', 'Apple TV', 'Apple Music', 'Apple Arcade', 'Apple Fitness+', 'Apple News+', 'Apple Podcasts', 'Apple Books', 'App Store']],
  ],
  [['Apple Store', ['Find a Store', 'Genius Bar', 'Today at Apple', 'Group Reservations', 'Apple Camp', 'Apple Store App', 'Certified Refurbished', 'Apple Upgrade', 'Apple Trade In', 'Financing', 'Carrier Deals at Apple', 'Order Status', 'Shopping Help']]],
  [
    ['For Business', ['Apple and Business', 'Shop for Business']],
    ['For Education', ['Apple and Education', 'Shop for K-12', 'Shop for College']],
    ['For Healthcare', ['Apple and Healthcare']],
    ['For Government', ['Apple and Government', 'Shop for Veterans and Military', 'Shop for State and Local Employees', 'Shop for Federal Employees']],
  ],
  [
    ['Apple Values', ['Accessibility', 'Education', 'Environment', 'Inclusion and Diversity', 'Privacy', 'Racial Equity and Justice', 'Supply Chain Innovation']],
    ['About Apple', ['Newsroom', 'Apple Leadership', 'Career Opportunities', 'Investors', 'Ethics & Compliance', 'Events', 'Contact Apple']],
  ],
];

const RULE = 'rgba(0, 0, 0, 0.16)';

export async function footer(op, k) {
  await op.pick('Footer');
  await op.remove();
  const group = ([title, links], later) => ({
    add: 'Container',
    name: 'Group',
    // a phone shows each group as one ruled row with a chevron; the links appear from Desktop up
    b: { layout: 'row', wrap: false, justify: 'between', align: 'center', gap: '0', paddingTop: '10px', paddingBottom: '10px', borderBottom: '1px', borderStyle: 'solid', borderColor: RULE },
    d: { layout: 'stack', justify: 'start', align: 'start', paddingTop: '0', paddingBottom: '0', borderBottom: '0', ...(later ? { marginTop: '14.4px' } : {}) },
    kids: [
      { add: 'Text', name: 'Group title', text: { Text: title }, b: type(12, 16, 400, '-0.12px', 'rgba(0, 0, 0, 0.88)'), d: { fontWeight: 600, marginBottom: '9.6px' } },
      { add: 'Text link', name: 'Group link', text: { Label: links[0] }, b: { ...type(12, 16, 400, '-0.12px', 'rgba(0, 0, 0, 0.72)'), marginBottom: '9.6px', maxWidth: '170px', textAlign: 'start', hide: true }, d: { hide: false }, copies: links.slice(1).map((Label) => ({ text: { Label } })) },
      // 18px box whose chevron is 9px wide; negative margins keep it from making the 16px row any taller
      { add: 'Icon', name: 'Group chevron', text: { Icon: 'chevron-down' }, b: { fontSize: '18px', iconStroke: 1.25, color: 'rgba(0, 0, 0, 0.88)', translateY: '-1px', marginTop: '-1px', marginBottom: '-1px', marginRight: '-3.5px' }, d: { hide: true } },
    ],
  });
  const legal = { ...type(12, 16, 400, '-0.12px', 'rgba(0, 0, 0, 0.72)') };
  const SMALLTEXT = { ...type(12, 16, 400, '-0.12px', 'rgba(0, 0, 0, 0.56)'), maxWidth: 'auto' };
  await k.put({
    pick: 'Site footer (all pages)',
    b: { bgColor: SNOW, paddingTop: '0', paddingBottom: '17px', paddingLeft: '16px', paddingRight: '16px' },
    d: { paddingBottom: '18px', paddingLeft: '22px', paddingRight: '22px' },
    kids: [
      {
        add: 'Container',
        name: 'Footer column',
        b: COLUMN,
        kids: [
          { add: 'Divider', name: 'Directory rule', b: { borderColor: RULE, marginBottom: '20px' } },
          {
            add: 'Container',
            name: 'Directory',
            b: { gap: '0' },
            d: { layout: 'row', wrap: false, align: 'start' },
            kids: DIRECTORY.map((groups) => ({
              add: 'Container',
              name: 'Column',
              b: { gap: '0' },
              d: { width: '196px' },
              kids: groups.map((g, i) => group(g, i > 0)),
            })),
          },
          { add: 'Text', name: 'More ways', text: { Text: 'More ways to shop: Find a store or other retailer near you. Or call the sample number 1-800-555-0100 any day.' }, b: { ...SMALLTEXT, marginTop: '17px' }, d: { marginTop: '27px' } },
          { add: 'Divider', name: 'Bottom rule', b: { borderColor: RULE, marginTop: '18px', marginBottom: '19px', hide: true }, d: { hide: false } },
          {
            add: 'Container',
            name: 'Legal row',
            b: { layout: 'stack', align: 'start', gap: '0', marginTop: '17px' },
            d: { layout: 'row', wrap: false, align: 'center', gap: '18px', marginTop: '0' },
            kids: [
              { add: 'Text', name: 'Copyright', text: { Text: 'Copyright \u00a9 2026 Acme Inc. All rights reserved.' }, b: { ...SMALLTEXT, marginTop: '17px' }, d: { marginTop: '0', marginRight: '12px' } },
              {
                add: 'Container',
                name: 'Legal links',
                b: { layout: 'row', gap: '18px', rowGap: '8px', marginTop: '8px' },
                d: { wrap: false, marginTop: '0' },
                kids: [{ add: 'Text link', name: 'Legal link', text: { Label: 'Privacy Policy' }, b: legal, copies: ['Terms of Use', 'Sales and Refunds', 'Legal', 'Site Map'].map((Label) => ({ text: { Label } })) }],
              },
              {
                // first on a phone, last from Desktop up
                add: 'Container',
                name: 'Locale links',
                b: { layout: 'row', gap: '17px', order: -1 },
                d: { wrap: false, marginLeft: 'auto', order: 0 },
                kids: [{ add: 'Text link', name: 'Locale link', text: { Label: 'United States (English)' }, b: legal, copies: [{ text: { Label: 'Espa\u00f1ol' } }] }],
              },
            ],
          },
        ],
      },
    ],
  });
}
