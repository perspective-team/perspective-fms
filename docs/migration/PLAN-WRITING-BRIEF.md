# Brief: menulis satu rencana fase

Kamu menulis **satu** file rencana fase untuk migrasi perspective-fms ke `be-fms` + `fe-fms`. Rencana ini nanti dieksekusi agen lain yang belum pernah melihat kode ini, tugas per tugas, tanpa bisa bertanya. Jadi tulis keputusan yang tidak bisa mereka ambil sendiri: file mana, nama dan signature apa, nilai apa dari spec, tes apa yang membuktikan tugas selesai.

## Baca dulu (urut)

1. `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/docs/migration/00-master-plan.md`: keputusan D1 sampai D14, struktur repo, Global Constraints, interface lintas fase (bagian 6), resep porting (bagian 7), daftar fase (bagian 8). Ini mengikat.
2. `.../docs/migration/P0-bootstrap.md`: contoh gaya dan kedalaman yang diharapkan.
3. `.../docs/migration/inventory-backend.md` dan `inventory-frontend.md`: fakta kode lama.
4. Kode lama yang relevan dengan fasemu di `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms` (baca seperlunya, jangan semua).
5. Kode template sebagai acuan API yang ada: repo hasil generate di `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms` dan `/Users/nexiomacbookpro/Desktop/Tools/Perspective/fe-fms` (kalau belum ada, pakai salinan percobaan di `/private/tmp/claude-501/-Users-nexiomacbookpro-Desktop-Tools-Perspective/18ad90aa-ccb4-4e23-864b-944786ffd2a9/scratchpad/gen/be-fms` dan `.../gen/fe-fms`). Contoh modul API lengkap: `apps/api/src/modules/orders/`. Export core: `packages/core/src/index.ts`. Runtime worker: `apps/worker/src/runtime/`. Web: `apps/web/src/i18n/`, `apps/web/src/proxy.ts`, `apps/web/src/platform/headers.ts`. Daftar file milik template: `.template-owned`. Aturan: `docs/CODING-STANDARD.md`, `packages/tooling/eslint.mjs`.

Jangan mengubah file apa pun selain file rencana yang kamu tulis.

## Bentuk file

Header wajib (salin, isi):

```markdown
# P<n>: <judul> Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** <satu kalimat>

**Architecture:** <2 sampai 3 kalimat>

**Tech Stack:** <library kunci>

**Spec:** <file spec + bagian master plan yang dipakai>

## Global Constraints

<"Semua baris di 00-master-plan.md bagian 5 berlaku." + tambahan khusus fase ini, satu baris tiap aturan, nilai persis>

## Review Focus

<maksimal 5 input atau kondisi yang tidak tertangkap tes tugas mana pun tapi paling mungkin bikin pengguna kecewa, plus perilaku yang diharapkan. Tiap baris punya langkah tes di tugas pemiliknya.>

---
```

Tiap tugas:

````markdown
### Task N: <nama>

**Files:**
- Create: `path/persis`
- Modify: `path/persis` (bagian mana)
- Test: `path/persis.test.ts`

**Interfaces:**
- Consumes: <dari tugas/fase sebelumnya, signature persis>
- Produces: <yang dipakai tugas/fase berikutnya, signature persis>

- [ ] **Step 1: Tulis tes yang gagal**
  <nama tes + assertion sebagai kode, dengan nilai persis dari spec atau kode lama>
- [ ] **Step 2: Jalankan, pastikan gagal**
  Run: `<perintah>` Expected: FAIL <alasan>
- [ ] **Step 3: Implementasi `<signature>` di `<file>`**
  <satu baris pendekatan; kode cuma kalau algoritmanya tidak ditentukan signature + tes. Untuk port: sebut sumber lama `perspective-fms/<path>:<baris>-<baris>` dan apa yang berubah (Kysely, Clock, konstanta, pecah file).>
- [ ] **Step 4: Jalankan, pastikan lulus**
  Run: `<perintah>` Expected: PASS
- [ ] **Step 5: Commit**
```bash
git add <path persis>
git commit -m "<type>(<scope>): <pesan bahasa Inggris>"
```
````

## Aturan isi

- Satu tugas = unit terkecil dengan siklus tes sendiri yang layak direview. Setup, config, docs digabung ke tugas yang butuh. Target 6 sampai 15 tugas per fase.
- Pakai nama interface di master plan bagian 6 **persis**. Butuh interface lintas fase baru? Tulis di Produces tugasmu dan daftarkan di bagian akhir file "Interface baru untuk master plan".
- Rencana harus lebih pendek dari kode yang dijelaskannya. Untuk port, jangan salin kode lama ke rencana; tunjuk file dan baris sumbernya.
- Tidak ada baris yang tidak memutuskan apa-apa ("tangani edge case", "tambah validasi yang sesuai", "TBD").
- Tiap tugas yang mengubah perilaku yang terlihat pengguna menyebut cara cek manual/browser yang konkret.
- Tiap fase berakhir dengan tugas gerbang: perintah gerbang persis (lihat master plan bagian 8), update `docs/PROGRESS.md`, docs yang terdampak, merge `--no-ff` ke `dev`.
- Kode lama ambigu atau bertentangan dengan aturan template: putuskan, tulis alasannya satu baris di tugas itu, dan daftarkan di bagian akhir "Asumsi".
- Bahasa: prosa Bahasa Indonesia jelas, kode/identifier/commit bahasa Inggris. Tanpa em dash (U+2014) dan en dash (U+2013).
- Aturan shell Abel (tulis juga di rencana kalau ada langkah shell): satu perintah sederhana per langkah, tanpa `$(...)`, backtick, `for`/`while`, subshell; baca file pakai Read/Grep/Glob; ubah file pakai Edit/Write; jangan `rm -rf`.
- Tidak ada `git push`, pembuatan repo GitHub, deploy.

## Self-review sebelum selesai

1. Tiap kebutuhan fase (master plan bagian 8 + inventaris) punya tugas.
2. Tiap langkah bisa dikerjakan dengan tepat satu cara yang masuk akal.
3. Nama tipe, fungsi, dan properti konsisten antar tugas dan dengan master plan.
4. Review Focus terisi dan tiap barisnya punya tes.
5. Panjang wajar (bukan transkrip kode).

## Balasan ke pemberi tugas

Path file + ringkasan maksimal 25 baris: daftar tugas (1 baris tiap tugas), interface baru, asumsi, dan pertanyaan yang benar-benar perlu Abel.
