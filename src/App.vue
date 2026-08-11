<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { eventIdFromPath, getEvent, searchByFace, zipUrl } from './api'

// One of: loading | landing | blocked | scan | camera | searching | results
const view = ref('loading')
const event = ref(null)
const photos = ref([])
const notice = ref('')
const blocked = ref({ title: '', body: '' })
const picker = ref(null)
const video = ref(null)
let stream = null

// getUserMedia only exists on a secure origin (https, or localhost in dev).
// Where it is missing the file input still works, so the button falls back to
// it rather than the page offering a camera that cannot open.
const canUseCamera = !!navigator.mediaDevices?.getUserMedia

const eventId = eventIdFromPath()

const BLOCKED_COPY = {
  expired: e => ({
    title: 'Event sudah berakhir',
    body: `Galeri ini ditutup pada ${e.end_date || '-'}. Hubungi penyelenggara jika kamu masih membutuhkan fotonya.`,
  }),
  upcoming: e => ({
    title: 'Belum dimulai',
    body: `Galeri ini dibuka pada ${e.start_date || '-'}.`,
  }),
  inactive: () => ({
    title: 'Galeri tidak tersedia',
    body: 'Silakan hubungi penyelenggara acara.',
  }),
}

function block(title, body) {
  blocked.value = { title, body }
  view.value = 'blocked'
}

onMounted(async () => {
  // No event in the path means someone typed the domain rather than scanning a
  // QR — that is a first impression, not an error. A malformed id still is one.
  if (!eventId) return (view.value = 'landing')
  try {
    const data = await getEvent(eventId)
    event.value = data
    document.title = `${data.name} — Fotolovgo`
    if (data.state !== 'live') {
      const { title, body } = BLOCKED_COPY[data.state](data)
      return block(title, body)
    }
    view.value = 'scan'
  } catch {
    block('Galeri tidak ditemukan', 'Periksa kembali tautan atau QR yang kamu pindai.')
  }
})

// ── Camera ──────────────────────────────────────────────────────────────────
async function openCamera() {
  if (!canUseCamera) return picker.value.click()
  notice.value = ''
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 } },
      audio: false,
    })
    view.value = 'camera'
    // The <video> only exists once the view switches, so bind after the render.
    await nextTick()
    video.value.srcObject = stream
    await video.value.play()
  } catch (err) {
    stopCamera()
    view.value = 'scan'
    // A denied permission is not an error to retry blindly — point at the file
    // picker, which needs no permission at all.
    notice.value = err.name === 'NotAllowedError'
      ? 'Akses kamera ditolak. Izinkan kamera di browser, atau unggah foto dari galeri.'
      : 'Kamera tidak bisa dibuka. Coba unggah foto dari galeri.'
  }
}

// Releases the device — without this the camera light stays on after capture.
function stopCamera() {
  stream?.getTracks().forEach(t => t.stop())
  stream = null
  if (video.value) video.value.srcObject = null
}

function closeCamera() {
  stopCamera()
  view.value = 'scan'
}

function capture() {
  const v = video.value
  if (!v?.videoWidth) return
  const canvas = document.createElement('canvas')
  canvas.width = v.videoWidth
  canvas.height = v.videoHeight
  // Drawn unmirrored on purpose: only the preview is flipped, so the frame the
  // recognizer receives matches how the photographer's camera saw the guest.
  canvas.getContext('2d').drawImage(v, 0, 0)
  stopCamera()
  canvas.toBlob(
    blob => blob && search(new File([blob], 'selfie.jpg', { type: 'image/jpeg' })),
    'image/jpeg',
    0.9,
  )
}

onUnmounted(stopCamera)

async function onPick(e) {
  const file = e.target.files?.[0]
  // Reset so picking the same file twice still fires a change event.
  e.target.value = ''
  if (!file) return
  search(file)
}

async function search(file) {
  view.value = 'searching'
  notice.value = ''
  try {
    const res = await searchByFace(eventId, file)
    photos.value = res.data || []
    if (photos.value.length) {
      selected.value = new Set(photos.value.map(p => p.photo_id))
      view.value = 'results'
    } else {
      notice.value = 'Belum ada foto yang cocok. Coba di tempat yang lebih terang, wajah menghadap kamera.'
      view.value = 'scan'
    }
  } catch (err) {
    // The event can expire between page load and scan — say so properly
    // instead of showing it as a failed selfie.
    if (err.status === 410) {
      return block('Event sudah berakhir', 'Galeri ini ditutup saat kamu sedang mencari.')
    }
    notice.value = err.message
    view.value = 'scan'
  }
}

// ── Selection ───────────────────────────────────────────────────────────────
// Everything starts selected: a guest who just scanned their face wants their
// photos, so "download" should be one tap and deselecting is the rarer edit.
const selected = ref(new Set())

const allSelected = computed(() =>
  photos.value.length > 0 && selected.value.size === photos.value.length,
)

function toggle(id) {
  // Reassign so Vue sees the change — a Set mutated in place is not reactive.
  const next = new Set(selected.value)
  next.has(id) ? next.delete(id) : next.add(id)
  selected.value = next
}

function toggleAll() {
  selected.value = allSelected.value
    ? new Set()
    : new Set(photos.value.map(p => p.photo_id))
}

// One photo goes straight to the file; several go through the ZIP endpoint, so
// the guest gets a single download instead of a browser blocking the 2nd–Nth.
const downloadHref = computed(() => {
  const ids = photos.value.filter(p => selected.value.has(p.photo_id)).map(p => p.photo_id)
  if (ids.length === 1) {
    return photos.value.find(p => p.photo_id === ids[0]).download_url
  }
  return zipUrl(eventId, ids)
})

function rescan() {
  stopCamera()
  notice.value = ''
  photos.value = []
  selected.value = new Set()
  view.value = 'scan'
}
</script>

<template>
  <div class="wrap" :class="{ docked: view === 'results' && selected.size }">
    <header style="text-align: center; margin-bottom: 28px;">
      <div class="eyebrow">{{ view === 'landing' ? 'Fotolovgo' : 'Event Gallery' }}</div>
      <h1 v-if="view === 'landing'">Foto acaramu, temukan lewat wajahmu.</h1>
      <h1 v-else>{{ event?.name || 'Event Gallery' }}</h1>
      <p v-if="view === 'landing'" class="sub">Gratis, dan tanpa perlu daftar akun.</p>
      <p v-else-if="view === 'scan' || view === 'searching'" class="sub">
        Scan wajah kamu, lalu unduh fotomu — gratis.
      </p>
    </header>

    <!-- Root of the domain: nobody arrives here with an event, so explain what
         this is and where the QR comes from instead of showing "not found". -->
    <div v-if="view === 'landing'" class="card">
      <!-- The whole product in one loop: a wall of event photos, a scan passing
           over it, and only the guest's own photos lighting up behind it. -->
      <div class="hero" aria-hidden="true">
        <div class="hero-grid"><span v-for="n in 9" :key="n" /></div>
        <span class="hero-sweep" />
      </div>
      <ol class="how">
        <li>
          <b>1</b>
          <div>
            <strong>Pindai QR di acara</strong>
            <span>Penyelenggara memasang kode QR galeri di lokasi acara.</span>
          </div>
        </li>
        <li>
          <b>2</b>
          <div>
            <strong>Pindai wajahmu</strong>
            <span>Satu selfie, lalu kami carikan foto yang ada kamu di dalamnya.</span>
          </div>
        </li>
        <li>
          <b>3</b>
          <div>
            <strong>Unduh fotomu</strong>
            <span>Resolusi penuh, tanpa watermark, tanpa biaya.</span>
          </div>
        </li>
      </ol>

      <p class="note">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 16v-4M12 8h.01" />
        </svg>
        <span>Galeri hanya terbuka lewat tautan atau QR dari penyelenggara acaramu.</span>
      </p>
    </div>

    <!-- Loading -->
    <div v-if="view === 'loading'" class="card">
      <div class="spinner" />
      <p class="sub">Memuat galeri…</p>
    </div>

    <!-- Expired / upcoming / inactive / not found -->
    <div v-else-if="view === 'blocked'" class="card">
      <div class="icon-lg">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
        </svg>
      </div>
      <h2 style="margin-bottom: 8px; font-size: 19px;">{{ blocked.title }}</h2>
      <p class="sub">{{ blocked.body }}</p>
    </div>

    <!-- Searching -->
    <div v-else-if="view === 'searching'" class="card">
      <div class="spinner" />
      <p class="sub">Mencari wajah kamu…</p>
    </div>

    <!-- Scan -->
    <div v-else-if="view === 'scan'" class="card">
      <!-- Animated framing target: shows what the app is about to do before it
           asks for the camera, which is the moment guests hesitate. -->
      <div class="scanner" aria-hidden="true">
        <svg viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round">
          <g class="brackets" stroke-width="2.6">
            <path d="M4 20V10a6 6 0 0 1 6-6h10" />
            <path d="M44 4h10a6 6 0 0 1 6 6v10" />
            <path d="M60 44v10a6 6 0 0 1-6 6H44" />
            <path d="M20 60H10a6 6 0 0 1-6-6V44" />
          </g>
          <g class="face" stroke-width="2.2">
            <circle cx="32" cy="27" r="8.5" />
            <path d="M18 49a14.5 14.5 0 0 1 28 0" />
          </g>
        </svg>
        <span class="sweep" />
      </div>

      <button class="btn" @click="openCamera">
        {{ notice ? 'Coba lagi' : 'Ambil foto selfie' }}
      </button>
      <button class="btn ghost" @click="picker.click()">Unggah dari galeri</button>
      <!-- capture="user" still opens the phone camera app directly for anyone
           who takes this path instead of the in-page one. -->
      <input ref="picker" type="file" accept="image/*" capture="user" hidden @change="onPick" />

      <p v-if="notice" class="hint err">{{ notice }}</p>

      <ul class="tips">
        <li>Cari tempat yang cukup terang</li>
        <li>Wajah menghadap lurus ke kamera</li>
        <li>Lepas masker atau kacamata hitam</li>
      </ul>
    </div>

    <!-- Sets expectations before the camera prompt: three steps, no payment. -->
    <ol v-if="view === 'scan'" class="steps">
      <li><b>1</b>Scan wajah</li>
      <li><b>2</b>Fotomu muncul</li>
      <li><b>3</b>Unduh gratis</li>
    </ol>

    <!-- Camera: live preview, capture in-page -->
    <div v-else-if="view === 'camera'" class="card" style="padding: 16px;">
      <div class="stage">
        <video ref="video" playsinline muted autoplay />
        <div class="guide" />
      </div>
      <button class="btn" style="margin-top: 16px;" @click="capture">Ambil</button>
      <button class="btn ghost" @click="closeCamera">Batal</button>
      <p class="hint">Posisikan wajah di dalam lingkaran, lalu tekan Ambil.</p>
    </div>

    <!-- Results -->
    <template v-else-if="view === 'results'">
      <div class="bar">
        <div>
          <h2>{{ photos.length }} foto ditemukan</h2>
          <span class="free">Gratis</span>
        </div>
        <button class="link" @click="toggleAll">
          {{ allSelected ? 'Batal pilih' : 'Pilih semua' }}
        </button>
      </div>

      <div class="grid">
        <button
          v-for="p in photos"
          :key="p.photo_id"
          type="button"
          class="tile"
          :class="{ on: selected.has(p.photo_id) }"
          :aria-pressed="selected.has(p.photo_id)"
          @click="toggle(p.photo_id)"
        >
          <img loading="lazy" :src="p.thumbnail_url" :alt="p.filename || 'Foto'" />
          <span class="check">
            <svg viewBox="0 0 24 24" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </span>
        </button>
      </div>

      <!-- Preview thumbnails are watermarked; the downloaded file is not. Say
           so here or guests assume the watermark is what they are getting. -->
      <p class="note">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 16v-4M12 8h.01" />
        </svg>
        <span>Pratinjau memakai watermark. <b>Foto yang kamu unduh bersih tanpa watermark.</b></span>
      </p>

      <button class="restart" @click="rescan">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 12a9 9 0 1 0 3-6.7M3 4v4h4" />
        </svg>
        Scan ulang
      </button>
    </template>

    <!-- Download bar: only while something is selected, so it never covers the
         grid for nothing. Sits above the home indicator on iOS. -->
    <a
      v-if="view === 'results' && selected.size"
      class="dock"
      :href="downloadHref"
      :download="selected.size === 1 ? '' : undefined"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14" />
      </svg>
      Unduh {{ selected.size }} foto
    </a>

    <footer>Fotolovgo <span>by Ownize</span></footer>
  </div>
</template>
