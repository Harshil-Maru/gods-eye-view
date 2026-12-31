import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ageText,
  collectionWarning,
  factsHtml,
  markdownToHtml,
  originText,
  orbitClassText,
  stateOf,
  whatItIs,
} from './argusText.js';

const NOW = Date.parse('2026-12-28T12:00:00Z');

test('the Markdown of an answer becomes HTML', () => {
  assert.equal(
    markdownToHtml('## Title\n\nOne **bold**\nand *quiet* `code`\n\n---\nEnd'),
    '<h4>Title</h4><p>One <strong>bold</strong><br>and <em>quiet</em> <code>code</code></p><hr><p>End</p>',
  );
  assert.equal(
    markdownToHtml('- a\n  - b\n- c\n3. d\n4. e'),
    '<ul><li>a</li><li class="argus-inner">b</li><li>c</li></ul><ol start="3"><li>d</li><li>e</li></ol>',
  );
  assert.equal(
    markdownToHtml('| A | B |\n|---|:-:|\n| 1 | 2 |'),
    '<div class="argus-scroll"><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></div>',
  );
  assert.equal(markdownToHtml(null), '');
});

test('stars that are no Markdown stay as they are', () => {
  assert.equal(markdownToHtml('SL-8 DEB * 2 * 3'), '<p>SL-8 DEB * 2 * 3</p>');
});

test('an answer cannot bring its own HTML or a script as a link', () => {
  assert.equal(
    markdownToHtml('<img src=x onerror=alert(1)> [a](javascript:alert(1))'),
    '<p>&#60;img src=x onerror=alert(1)&#62; [a](javascript:alert(1))</p>',
  );
  const link = (address) =>
    `<p><a href="${address}" target="_blank" rel="noopener noreferrer">b</a></p>`;
  assert.equal(
    markdownToHtml('[b](https://nasa.gov)'),
    link('https://nasa.gov'),
  );
  // A quotation mark cannot end the address and start another attribute
  assert.equal(
    markdownToHtml('[b](https://nasa.gov/"onclick="x)'),
    link('https://nasa.gov/&#34;onclick=&#34;x'),
  );
});

test('an age is told in words', () => {
  for (const [time, text] of [
    ['2026-12-28T11:30:00Z', 'less than 1 h old'],
    ['2026-12-28T14:00:00Z', 'less than 1 h old'], // Published for a later time
    ['2026-12-28T03:40:00Z', '8 h old'],
    ['2026-12-01T12:00:00Z', '27 days old'],
    [null, 'age unknown'],
  ])
    assert.equal(ageText(time, NOW), text, String(time));
});

test('a collection that is late is told in words', () => {
  for (const [time, words] of [
    ['2026-12-27T14:30:00Z', null], // One day, as planned
    ['2026-12-26T18:00:00Z', 'for 42 hours'],
    ['2026-12-25T12:00:00Z', 'for 3 days'],
    [null, null], // It never ran
    [undefined, null],
  ]) {
    const warning = collectionWarning(time, NOW);
    if (words) assert.ok(warning.includes(words), warning);
    else assert.equal(warning, '', String(time));
  }
});

test('the origin of a value names everything that is known about it', () => {
  const time = '2026-12-28T04:00:00Z';
  assert.equal(
    originText(
      {
        source: 'Space-Track',
        time,
        confidence: 1,
        confirmed_by: ['CelesTrak', 'N2YO'],
      },
      NOW,
    ),
    'Space-Track · 8 h old · confidence 1.0 · confirmed by CelesTrak and N2YO',
  );
  assert.equal(
    originText(
      { source: 'CelesTrak', calculated: true, time, confidence: 0.9 },
      NOW,
    ),
    "Calculated from CelesTrak's orbit · 8 h old · confidence 0.9",
  );
});

test('facts show their origin, other opinions and what is missing', () => {
  const origin = {
    source: 'ESA DISCOS',
    time: '2026-12-28T04:00:00Z',
    confidence: 0.9,
  };
  const html = factsHtml(
    {
      operator: 'ISRO <b>',
      country: 'IND',
      country_name: 'India',
      mass_kg: 1560.4,
      launch_date: '2019-11-27',
      mission: null,
      mission_estimate: 'Earth observation',
      mission_estimate_explanation: 'No source gives its mission.',
      origins: {
        operator: { ...origin, others: { 'N2YO <i>': 'Someone else' } },
        country: origin,
        mass_kg: origin,
        launch_date: origin,
      },
    },
    NOW,
  );
  assert.match(
    html,
    /<dt>Operator<\/dt><dd>ISRO &#60;b&#62;<small>ESA DISCOS · 8 h old · confidence 0\.9<\/small><small class="argus-conflict">N2YO &#60;i&#62; says: Someone else<\/small>/,
  );
  assert.match(html, /India \(IND\)/);
  assert.match(html, /1,560 kg/);
  assert.match(html, /27 Nov 2019/);
  assert.match(
    html,
    /Earth observation \(estimate\)<small>Estimated by ARGUS, not a fact\. No source gives its mission\./,
  );
  assert.match(html, /No source gives: status, shape\./);
});

test('without an answer the card does not say that a source is silent', () => {
  assert.equal(factsHtml({ norad_id: 1 }), '');
});

test('one sentence says what an object is, and only what is known', () => {
  const is = (summary) => whatItIs({ origins: {}, ...summary });
  const india = { country: 'IND', country_name: 'India' };
  assert.equal(
    is({ ...india, mission: 'Defense Imaging' }),
    'Military satellite of India that takes pictures of Earth.',
  );
  assert.equal(
    is({ mission: 'Commercial Com/MetRO' }),
    'Commercial satellite that relays calls, data or broadcasts and measures the air for weather forecasts.',
  );
  assert.equal(
    is({ ...india, mission: 'Civil Weapon' }),
    'Satellite of India. Its mission: Civil Weapon.',
  );
  assert.equal(
    is({ ...india, mission: null, mission_estimate: 'Navigation' }),
    'Satellite of India. ARGUS estimates that it sends signals for navigation.',
  );
  assert.equal(is({}), 'Satellite. No source says what it does.');
  assert.equal(
    is({ country: 'PRC', object_type: 'DEBRIS' }),
    'Piece of debris of PRC.',
  );
  assert.equal(whatItIs({ norad_id: 1 }), '');
});

test('the state never sounds safer than the orbit check', () => {
  const tone = (summary) => stateOf(summary).tone;
  assert.equal(tone({ is_anomaly: null }), 'gray');
  assert.equal(tone({ is_anomaly: false, anomaly_weak_check: true }), 'gray');
  assert.equal(tone({ is_anomaly: false }), 'green');
  const both = stateOf({ is_anomaly: true, is_threat: true, country: 'PRC' });
  assert.equal(both.title, 'Unusual orbit');
  assert.match(both.text, /belongs to PRC.*possible threat/);
  assert.equal(
    stateOf({ is_anomaly: false, is_threat: true, country: 'PRC' }).title,
    'Worth watching',
  );
});

test('the class of an orbit is explained', () => {
  assert.equal(orbitClassText({ orbit_class: 'LEO' }), 'LEO, low orbit');
  assert.equal(orbitClassText({ orbit_class: 'NEW' }), 'NEW');
  assert.equal(orbitClassText({}), 'Not known');
});
