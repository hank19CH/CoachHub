import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeVideoUrl, videoSource } from '../src/utils/video'

const yt = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&rel=0'

test('every common YouTube link plays in the app', () => {
  for (const link of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ?si=abc',
    'youtube.com/shorts/dQw4w9WgXcQ',
    'https://m.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ',
  ]) assert.deepEqual(videoSource(link), { kind: 'embed', src: yt }, link)
  assert.equal(videoSource('https://youtu.be/dQw4w9WgXcQ?t=1m30s')?.src, `${yt}&start=90`)
})

test('Vimeo, including unlisted videos', () => {
  assert.equal(videoSource('https://vimeo.com/76979871')?.src, 'https://player.vimeo.com/video/76979871')
  assert.equal(videoSource('https://vimeo.com/76979871/ab12cd')?.src, 'https://player.vimeo.com/video/76979871?h=ab12cd')
})

test('files play directly, other pages open as links', () => {
  assert.equal(videoSource('https://x.example.com/a/squat.MP4?token=1')?.kind, 'file')
  assert.equal(videoSource('https://www.instagram.com/reel/abc/')?.kind, 'link')
  assert.equal(videoSource('https://www.youtube.com/@somecoach')?.kind, 'link')
})

test('unsafe or unreadable links are refused', () => {
  for (const bad of ['', '   ', 'javascript:alert(1)', 'data:text/html,x', 'my squat video', 'video']) {
    assert.equal(normalizeVideoUrl(bad), null, bad)
    assert.equal(videoSource(bad), null, bad)
  }
})
