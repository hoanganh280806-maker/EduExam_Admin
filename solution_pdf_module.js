(function () {
    const LOCAL_PREFIX = 'eduexam_solution_pdf_v1_';
    const A4_PREVIEW_WIDTH = 900; // chuẩn tỷ lệ A4 nét, nhẹ cho xem trước

    class SolutionPdfModule {
        constructor(options = {}) {
            this.rtdb = options.rtdb || null;
            this.getAdminSession = options.getAdminSession || (() => null);
            this.getExams = options.getExams || (() => []);
            this.onNotify = options.onNotify || ((msg) => console.log(msg));

            this.container = null;
            this.selectedExamId = '';
            this.draftPdf = null; // { fileName, sizeBytes, pageCount, dataUrl, pages: [{ page, width, height, dataUrl }] }
            this.remotePdf = null;
            this.previewPageIdx = 0;
            this.isBusy = false;
        }

        mount(targetEl) {
            if (!targetEl) return;
            this.container = targetEl;
            const exams = this.getExams();
            if (!this.selectedExamId && exams.length > 0) {
                this.selectedExamId = exams[0].id;
            }
            this.render();
            if (this.selectedExamId) {
                this.loadExamSolution(this.selectedExamId);
            }
        }

        refreshExams() {
            if (!this.container) return;
            const exams = this.getExams();
            if (this.selectedExamId && !exams.some(e => e.id === this.selectedExamId)) {
                this.selectedExamId = exams[0]?.id || '';
            }
            const sel = this.container.querySelector('#sol-exam-select');
            if (sel) {
                sel.innerHTML = this._buildExamOptionsHtml(exams);
                sel.value = this.selectedExamId;
            }
        }

        _buildExamOptionsHtml(exams) {
            if (!exams.length) return `<option value="">-- Chưa có đề thi đã xuất bản --</option>`;
            return exams.map(ex =>
                `<option value="${this._esc(ex.id)}">${this._esc(ex.title)} (${this._esc(ex.id)})</option>`
            ).join('');
        }

        _normalizeDoc(doc) {
            if (!doc) return null;
            let pages = Array.isArray(doc.pages) ? doc.pages : [];
            if (!pages.length && Array.isArray(doc.previews)) {
                pages = doc.previews.map((img, idx) => ({
                    page: idx + 1,
                    dataUrl: typeof img === 'string' ? img : (img?.dataUrl || '')
                }));
            }
            pages = pages.filter(p => p && p.dataUrl);
            return {
                ...doc,
                pages,
                pageCount: doc.pageCount || pages.length
            };
        }

        async loadExamSolution(examId) {
            this.selectedExamId = examId || '';
            this.draftPdf = null;
            this.remotePdf = null;
            this.previewPageIdx = 0;

            if (!this.selectedExamId) {
                this._renderStatusAndPreview();
                return;
            }

            let loaded = null;
            if (this.rtdb) {
                try {
                    const snap = await this.rtdb.ref(`examSolutions/${this.selectedExamId}`).once('value');
                    loaded = snap.val();
                } catch (_) { /* fallback local */ }
            }

            if (!loaded) {
                try {
                    const raw = localStorage.getItem(LOCAL_PREFIX + this.selectedExamId);
                    if (raw) loaded = JSON.parse(raw);
                } catch (_) {}
            }

            this.remotePdf = this._normalizeDoc(loaded);
            this._renderStatusAndPreview();
        }

        async handleFileChange(event) {
            const file = event.target?.files?.[0];
            if (!file) return;

            const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
            if (!isPdf) {
                this.onNotify('Vui lòng chọn đúng file PDF (.pdf)!', 'warning');
                event.target.value = '';
                return;
            }

            this.isBusy = true;
            this._renderStatusAndPreview('Đang đọc toàn bộ trang PDF...');

            try {
                const dataUrl = await this._readFileAsDataUrl(file);
                const pages = await this._renderAllPdfPages(dataUrl, (done, total) => {
                    this._renderStatusAndPreview(`Đang xuất ảnh chuẩn A4: trang ${done} / ${total}...`);
                });

                this.draftPdf = {
                    fileName: file.name,
                    sizeBytes: file.size,
                    pageCount: pages.length,
                    dataUrl,
                    pages
                };
                this.previewPageIdx = 0;
                this.onNotify(`Đã đọc đủ ${pages.length} trang PDF (1 trang = 1 ảnh A4). Bấm Lưu để gắn vào đề.`, 'success');
            } catch (err) {
                console.error(err);
                this.onNotify('Không đọc được file PDF lời giải!', 'error');
            } finally {
                this.isBusy = false;
                event.target.value = '';
                this._renderStatusAndPreview();
            }
        }

        async saveSolution() {
            if (!this.selectedExamId) {
                this.onNotify('Hãy chọn đề thi trước khi lưu!', 'warning');
                return;
            }
            if (!this.draftPdf?.pages?.length) {
                this.onNotify('Hãy chọn file PDF lời giải mới trước khi lưu!', 'warning');
                return;
            }

            const session = this.getAdminSession() || {};
            const baseMeta = {
                examId: this.selectedExamId,
                adminPrivateId: String(session.privateId || '').toUpperCase(),
                updatedBy: session.user || 'admin',
                fileName: this.draftPdf.fileName,
                sizeBytes: this.draftPdf.sizeBytes,
                pageCount: this.draftPdf.pages.length,
                updatedAtTs: Date.now(),
                updatedAt: new Date().toLocaleString('vi-VN')
            };

            const fullPayload = {
                ...baseMeta,
                dataUrl: this.draftPdf.dataUrl,
                pages: this.draftPdf.pages
            };

            // Bản nhẹ hơn (bỏ dataUrl gốc) dùng khi file PDF quá lớn khiến RTDB từ chối
            const pagesOnlyPayload = {
                ...baseMeta,
                pages: this.draftPdf.pages
            };

            this.isBusy = true;
            this._renderStatusAndPreview(`Đang lưu ${this.draftPdf.pages.length} trang lời giải...`);

            let savedCloudMode = null;
            if (this.rtdb) {
                try {
                    await this.rtdb.ref(`examSolutions/${this.selectedExamId}`).set(fullPayload);
                    savedCloudMode = 'full';
                } catch (err) {
                    console.warn('RTDB full payload failed, trying pages-only:', err);
                    try {
                        await this.rtdb.ref(`examSolutions/${this.selectedExamId}`).set(pagesOnlyPayload);
                        savedCloudMode = 'pages-only';
                    } catch (err2) {
                        console.warn('RTDB pages-only failed:', err2);
                    }
                }
            }

            try {
                localStorage.setItem(LOCAL_PREFIX + this.selectedExamId, JSON.stringify(fullPayload));
            } catch (_) {
                try {
                    localStorage.setItem(LOCAL_PREFIX + this.selectedExamId, JSON.stringify(pagesOnlyPayload));
                } catch (_) {}
            }

            this.remotePdf = this._normalizeDoc(savedCloudMode === 'full' ? fullPayload : pagesOnlyPayload);
            this.draftPdf = null;
            this.previewPageIdx = 0;
            this.isBusy = false;
            this._renderStatusAndPreview();

            if (savedCloudMode === 'full') {
                this.onNotify(`Đã lưu đủ ${this.remotePdf.pageCount} trang + file PDF gốc lên Firebase!`, 'success');
            } else if (savedCloudMode === 'pages-only') {
                this.onNotify(`Đã lưu đủ ${this.remotePdf.pageCount} trang ảnh A4 lên Firebase (bỏ bản PDF gốc do vượt hạn mức RTDB).`, 'warning');
            } else {
                this.onNotify('Không lưu được lên Firebase (kiểm tra dung lượng/Rules), đã lưu tạm trên trình duyệt.', 'warning');
            }
        }

        async deleteSolution() {
            if (!this.selectedExamId) return;
            if (this.rtdb) {
                try { await this.rtdb.ref(`examSolutions/${this.selectedExamId}`).remove(); } catch (_) {}
            }
            try { localStorage.removeItem(LOCAL_PREFIX + this.selectedExamId); } catch (_) {}
            this.remotePdf = null;
            this.draftPdf = null;
            this.previewPageIdx = 0;
            this._renderStatusAndPreview();
            this.onNotify('Đã gỡ PDF lời giải của đề thi.', 'info');
        }

        changePage(delta) {
            const active = this.draftPdf || this.remotePdf;
            const pages = active?.pages || [];
            if (!pages.length) return;
            const next = this.previewPageIdx + delta;
            if (next >= 0 && next < pages.length) {
                this.previewPageIdx = next;
                this._renderStatusAndPreview();
            }
        }

        downloadActivePdf() {
            const active = this.draftPdf || this.remotePdf;
            if (!active?.dataUrl) {
                this.onNotify('Bản lưu hiện tại chỉ có ảnh từng trang, không có file PDF gốc để tải.', 'warning');
                return;
            }
            const a = document.createElement('a');
            a.href = active.dataUrl;
            a.download = active.fileName || `loi-giai-${this.selectedExamId}.pdf`;
            a.click();
        }

        render() {
            if (!this.container) return;
            const exams = this.getExams();

            this.container.innerHTML = `
                <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
                    <div class="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                        <div>
                            <h2 class="text-xl font-bold text-slate-900">PDF Lời Giải Chi Tiết</h2>
                            <p class="text-xs text-slate-500 mt-1">Đọc đủ 100% số trang PDF • Mỗi trang xuất thành 1 ảnh chuẩn khổ A4.</p>
                        </div>
                        <div class="flex items-center gap-2">
                            <button type="button" id="sol-download-btn" onclick="window.__solPdfMod?.downloadActivePdf()" class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Tải PDF</button>
                            <button type="button" id="sol-delete-btn" onclick="window.__solPdfMod?.deleteSolution()" class="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold">Gỡ PDF</button>
                        </div>
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                        <div class="md:col-span-6">
                            <label class="block text-xs font-bold uppercase text-slate-500 mb-1">Chọn đề thi</label>
                            <select id="sol-exam-select" onchange="window.__solPdfMod?.loadExamSolution(this.value)" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900">
                                ${this._buildExamOptionsHtml(exams)}
                            </select>
                        </div>
                        <div class="md:col-span-4">
                            <label class="block text-xs font-bold uppercase text-slate-500 mb-1">Chọn file PDF lời giải</label>
                            <input type="file" id="sol-file-input" accept="application/pdf,.pdf" onchange="window.__solPdfMod?.handleFileChange(event)" class="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100">
                        </div>
                        <div class="md:col-span-2">
                            <button type="button" onclick="window.__solPdfMod?.saveSolution()" class="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs">Lưu PDF</button>
                        </div>
                    </div>

                    <div id="sol-meta-bar" class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2"></div>

                    <div class="space-y-2">
                        <div class="flex items-center justify-between">
                            <span class="text-xs font-bold uppercase text-slate-500">Xem trước trang lời giải (A4)</span>
                            <div class="flex items-center gap-2">
                                <button type="button" onclick="window.__solPdfMod?.changePage(-1)" class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold">Trước</button>
                                <span id="sol-page-ind" class="text-xs font-mono font-bold text-slate-700">0 / 0</span>
                                <button type="button" onclick="window.__solPdfMod?.changePage(1)" class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold">Sau</button>
                            </div>
                        </div>
                        <div id="sol-preview-box" class="bg-slate-100 rounded-2xl border border-slate-200 min-h-[360px] max-h-[72vh] overflow-y-auto overflow-x-hidden p-4 block"></div>
                    </div>
                </div>
            `;

            const sel = this.container.querySelector('#sol-exam-select');
            if (sel && this.selectedExamId) sel.value = this.selectedExamId;
            this._renderStatusAndPreview();
        }

        _renderStatusAndPreview(customStatus = '') {
            if (!this.container) return;
            const metaBar = this.container.querySelector('#sol-meta-bar');
            const pageInd = this.container.querySelector('#sol-page-ind');
            const previewBox = this.container.querySelector('#sol-preview-box');
            const dlBtn = this.container.querySelector('#sol-download-btn');
            const delBtn = this.container.querySelector('#sol-delete-btn');

            const active = this.draftPdf || this.remotePdf;
            const isDraft = Boolean(this.draftPdf);

            if (dlBtn) dlBtn.disabled = !active?.dataUrl;
            if (delBtn) delBtn.disabled = !this.remotePdf && !this.draftPdf;

            if (metaBar) {
                if (customStatus) {
                    metaBar.innerHTML = `<span class="font-semibold text-indigo-700">${this._esc(customStatus)}</span>`;
                } else if (!active) {
                    metaBar.innerHTML = `<span class="text-slate-500">Đề này chưa có file PDF lời giải.</span>`;
                } else {
                    const kb = ((active.sizeBytes || 0) / 1024).toFixed(1);
                    const totalPages = active.pages?.length || active.pageCount || 0;
                    const badge = isDraft
                        ? `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">Chưa lưu</span>`
                        : `<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">Đã lưu (${this._esc(active.updatedAt || '')})</span>`;
                    metaBar.innerHTML = `
                        <div class="flex items-center gap-2 flex-wrap">
                            ${badge}
                            <strong>${this._esc(active.fileName)}</strong>
                            <span class="text-slate-500">${kb} KB • ${totalPages} trang</span>
                        </div>
                    `;
                }
            }

            const pages = active?.pages || [];
            if (!pages.length) {
                if (pageInd) pageInd.textContent = '0 / 0';
                if (previewBox) {
                    previewBox.innerHTML = `<div class="py-24 text-center text-xs text-slate-400">Chưa có ảnh xem trước PDF.</div>`;
                }
                return;
            }

            if (this.previewPageIdx >= pages.length) this.previewPageIdx = pages.length - 1;
            if (pageInd) pageInd.textContent = `${this.previewPageIdx + 1} / ${pages.length}`;

            const cur = pages[this.previewPageIdx];
            if (previewBox) {
                // Khung trang A4 (tỷ lệ 1 / 1.414) căn giữa bằng margin auto, không bị flex-center cắt mép
                previewBox.innerHTML = `
                    <div class="mx-auto w-full max-w-[680px] bg-white shadow-md rounded-lg border border-slate-200 overflow-hidden" style="aspect-ratio: 210 / 297;">
                        <img src="${cur.dataUrl}" alt="Trang ${this.previewPageIdx + 1}" class="w-full h-full object-contain bg-white block">
                    </div>
                `;
                previewBox.scrollTop = 0;
            }
        }

        _readFileAsDataUrl(file) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
        }

        async _renderAllPdfPages(dataUrl, onProgress) {
            if (!window.pdfjsLib) return [];
            const base64 = String(dataUrl).split(',')[1] || '';
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

            const pdf = await window.pdfjsLib.getDocument({ data: bytes }).promise;
            const totalPages = pdf.numPages;
            const pages = [];

            for (let p = 1; p <= totalPages; p++) {
                if (typeof onProgress === 'function') onProgress(p, totalPages);

                const page = await pdf.getPage(p);
                const rawViewport = page.getViewport({ scale: 1 });
                const scale = A4_PREVIEW_WIDTH / Math.max(1, rawViewport.width);
                const viewport = page.getViewport({ scale });

                const canvas = document.createElement('canvas');
                canvas.width = Math.round(viewport.width);
                canvas.height = Math.round(viewport.height);

                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);

                await page.render({ canvasContext: ctx, viewport }).promise;

                pages.push({
                    page: p,
                    width: canvas.width,
                    height: canvas.height,
                    dataUrl: canvas.toDataURL('image/jpeg', 0.85)
                });
            }

            return pages;
        }

        _esc(v) {
            return String(v ?? '')
                .replace(/&/g, '&amp;').replace(/</g, '&lt;')
                .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }
    }

    window.SolutionPdfModule = SolutionPdfModule;
})();