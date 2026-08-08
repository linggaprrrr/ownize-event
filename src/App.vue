<script setup>
import { ref, onMounted } from 'vue'
import { eventIdFromPath, getEvent, searchByFace, zipUrl } from './api'

// One of: loading | blocked | scan | searching | results
const view = ref('loading')
const event = ref(null)
const photos = ref([])
const notice = ref('')
const blocked = ref({ title: '', body: '' })
const picker = ref(null)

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
  if (!eventId) return block('Galeri tidak ditemukan', 'Periksa kembali tautan atau QR yang kamu pindai.')
  try {
    const data = await getEvent(eventId)
    event.value = data
    document.title = `${data.name} — Ownize`
    if (data.state !== 'live') {
      const { title, body } = BLOCKED_COPY[data.state](data)
      return block(title, body)
    }
    view.value = 'scan'
  } catch {
    block('Galeri tidak ditemukan', 'Periksa kembali tautan atau QR yang kamu pindai.')
  }
})

async function onPick(e) {
  const file = e.target.files?.[0]
  // Reset so picking the same file twice still fires a change event.
  e.target.value = ''
  if (!file) return

  view.value = 'searching'
  notice.value = ''
  try {
    const res = await searchByFace(eventId, file)
    photos.value = res.data || []
    if (photos.value.length) {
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

function rescan() {
  notice.value = ''
  photos.value = []
  view.value = 'scan'
}
</script>

<template>
  <div class="wrap">
    <header style="text-align: center; margin-bottom: 28px;">
      <div class="eyebrow">Event Gallery</div>
      <h1>{{ event?.name || 'Event Gallery' }}</h1>
      <p v-if="view === 'scan' || view === 'searching'" class="sub">
        Scan wajah kamu, lalu unduh fotomu — gratis.
      </p>
    </header>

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
      <div class="icon-lg">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M9 10h.01M15 10h.01M8.5 14.5a4.5 4.5 0 0 0 7 0" />
        </svg>
      </div>
      <button class="btn" @click="picker.click()">
        {{ notice ? 'Coba lagi' : 'Ambil foto selfie' }}
      </button>
      <!-- capture="user" opens the front camera on phones and falls back to a
           file picker on desktop. No camera library needed. -->
      <input ref="picker" type="file" accept="image/*" capture="user" hidden @change="onPick" />
      <p class="hint" :class="{ err: !!notice }">
        {{ notice || 'Arahkan kamera ke wajah kamu di tempat yang cukup terang.' }}
      </p>
    </div>

    <!-- Results -->
    <template v-else-if="view === 'results'">
      <div class="bar">
        <h2>{{ photos.length }} foto ditemukan</h2>
        <span class="sub" style="font-size: 13px;">Gratis</span>
      </div>

      <div class="grid">
        <a v-for="p in photos" :key="p.photo_id" class="tile" :href="p.download_url" download>
          <img loading="lazy" :src="p.thumbnail_url" :alt="p.filename || 'Foto'" />
          <span class="dl">
            <svg viewBox="0 0 24 24" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14" />
            </svg>
          </span>
        </a>
      </div>

      <a v-if="photos.length > 1" class="btn" style="margin-top: 18px;"
         :href="zipUrl(eventId, photos.map(p => p.photo_id))">
        Unduh semua
      </a>
      <button class="btn ghost" @click="rescan">Scan ulang</button>
      <p class="hint">Ketuk foto untuk mengunduh.</p>
    </template>

    <footer>Ownize</footer>
  </div>
</template>
