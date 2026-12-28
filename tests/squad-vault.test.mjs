import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  codeMatches, decryptVault, encryptVault, formatDuration, gameOpen, matchesQuery, monthLabel, parseVideoList, parseVimeoRef, sortVideos, squadRoute,
  titleDate,
} from '../scripts/squad-vault.mjs';

test('vault round-trips and rejects the wrong password', async () => {
  const payload = { videos: [{ id: '123456', h: 'abcdef12', title: 'Hi', date: '2024-01-02' }] };
  const vault = await encryptVault(payload, 'secret', { iterations: 1000 });
  assert.ok(!JSON.stringify(vault).includes('abcdef12'));
  assert.deepEqual(await decryptVault(vault, 'secret'), payload);
  await assert.rejects(decryptVault(vault, 'wrong'));
});

test('committed vault holds no plaintext links', () => {
  const raw = fs.readFileSync(new URL('../squad/vault.json', import.meta.url), 'utf8');
  assert.doesNotMatch(raw, /vimeo/i);
  assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ['data', 'iterations', 'iv', 'salt', 'v']);
});

test('parses every shape of Vimeo link', () => {
  assert.deepEqual(parseVimeoRef('https://vimeo.com/123456789'), { id: '123456789', hash: '' });
  assert.deepEqual(parseVimeoRef('https://vimeo.com/123456789/abc123def4?share=copy'), { id: '123456789', hash: 'abc123def4' });
  assert.deepEqual(parseVimeoRef('https://vimeo.com/manage/videos/123456789/abc123def4'), { id: '123456789', hash: 'abc123def4' });
  assert.deepEqual(parseVimeoRef('https://player.vimeo.com/video/123456789?h=abc123def4&badge=0'), { id: '123456789', hash: 'abc123def4' });
  assert.deepEqual(
    parseVimeoRef('<iframe src="https://player.vimeo.com/video/123456789?h=abc123def4&amp;app_id=1"></iframe>'),
    { id: '123456789', hash: 'abc123def4' },
  );
  assert.deepEqual(
    parseVimeoRef('https://vimeo.com/someone/my-film?share=copy'),
    { id: null, hash: '', url: 'https://vimeo.com/someone/my-film' },
  );
  assert.equal(parseVimeoRef('https://youtube.com/watch?v=x'), null);
});

test('reads overrides and skips notes', () => {
  const list = parseVideoList([
    '# notes',
    '',
    'https://vimeo.com/111111/aaaaaa1 | Custom title | 2020-05-01',
    '* https://vimeo.com/222222 | | not-a-date',
    'nonsense',
  ].join('\n'));
  assert.equal(list.length, 3);
  assert.deepEqual(list[0], {
    line: 3, source: 'https://vimeo.com/111111/aaaaaa1', id: '111111', hash: 'aaaaaa1', url: '', title: 'Custom title', date: '2020-05-01',
  });
  assert.equal(list[1].id, '222222');
  assert.equal(list[1].title, '');
  assert.equal(list[1].date, '');
  assert.equal(list[2].id, null);
});

test('search matches titles only, ignoring accents', () => {
  const video = { title: 'Japón trip', date: '2024-03-09 10:00:00' };
  assert.ok(matchesQuery(video, 'japon'));
  assert.ok(matchesQuery(video, 'TRIP jap'));
  assert.ok(!matchesQuery(video, '2024'));
  assert.ok(!matchesQuery(video, 'tokyo'));
});

test('formats durations like a track list', () => {
  assert.equal(formatDuration(33), '0:33');
  assert.equal(formatDuration(319), '5:19');
  assert.equal(formatDuration(874), '14:34');
  assert.equal(formatDuration(3723), '1:02:03');
  assert.equal(formatDuration(0), '');
  assert.equal(formatDuration(undefined), '');
});

test('dates from titles beat the upload date only with a month or quarter and a year', () => {
  assert.deepEqual(titleDate('Q2 2020 | Quarterly Review'), { date: '2020-04-01', label: 'Q2 2020' });
  assert.deepEqual(titleDate('Dec 2019 | Year in Review'), { date: '2019-12-01', label: 'Dec 2019' });
  assert.deepEqual(titleDate('Trip — September 2018'), { date: '2018-09-01', label: 'Sep 2018' });
  assert.equal(titleDate('Q3 Trailer'), null);
  assert.equal(titleDate('Q Something 2025'), null);
  assert.equal(titleDate('Raiders Announcement 2022'), null);
  assert.equal(titleDate('Marching 2020'), null);
  assert.equal(monthLabel('2025-08-30 09:21:08'), 'Aug 2025');
  assert.equal(monthLabel(''), '');
});

test('sorts by upload time either way', () => {
  const videos = [
    { title: 'B', date: '2023-01-01 10:00:00' },
    { title: 'A', date: '2025-06-01 09:00:00' },
    { title: 'C', date: '2023-01-01 09:00:00' },
  ];
  assert.deepEqual(sortVideos(videos).map(v => v.title), ['A', 'B', 'C']);
  assert.deepEqual(sortVideos(videos, 'oldest').map(v => v.title), ['C', 'B', 'A']);
  assert.equal(videos[0].title, 'B', 'does not mutate the input');
});

test('the address decides between the landing, the library, a video and the game', () => {
  const videos = [{ id: '111', title: 'One' }, { id: '222', title: 'Two' }];
  assert.deepEqual(squadRoute('', videos, true), { view: 'home' });
  assert.deepEqual(squadRoute('#videos', videos, true), { view: 'videos' });
  assert.deepEqual(squadRoute('#222', videos, true), { view: 'videos', video: videos[1] });
  assert.deepEqual(squadRoute('222', videos), { view: 'videos', video: videos[1] });
  assert.deepEqual(squadRoute('#game', videos, true), { view: 'game' });
  assert.deepEqual(squadRoute('#game', videos, false), { view: 'home' }, 'the landing waits while the game loads');
  assert.deepEqual(squadRoute('#999', videos, true), { view: 'home' }, 'a video that is no longer there');
  assert.deepEqual(squadRoute('#nonsense', videos, true), { view: 'home' });
  assert.deepEqual(squadRoute(undefined), { view: 'home' });
});

test('the game stays shut until it is switched on, except where it is being made', () => {
  assert.equal(gameOpen(false, 'www.example.com'), false);
  assert.equal(gameOpen(true, 'www.example.com'), true);
  assert.equal(gameOpen(false, '127.0.0.1'), true);
  assert.equal(gameOpen(false, 'localhost', '?x=1'), true);
  assert.equal(gameOpen(false, 'localhost', '?soon'), false, 'a way to see the shut tile while making it');
  assert.equal(gameOpen(false, 'localhost.example.com'), false);
});

test('a tester code is checked against its hash, whatever the case or spacing', async () => {
  const hash = createHash('sha256').update('open sesame').digest('hex');
  assert.equal(await codeMatches('open sesame', hash), true);
  assert.equal(await codeMatches('  Open Sesame ', hash), true);
  assert.equal(await codeMatches('open', hash), false);
  assert.equal(await codeMatches('', hash), false);
  assert.equal(await codeMatches(undefined, hash), false);
});
