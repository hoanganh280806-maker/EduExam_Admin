const VideoBankModule = {
    renderGrid() {
        const grid = document.getElementById('admin-videos-grid');
        if (!grid) return;
        const search = (document.getElementById('vid-bank-search')?.value || '').trim().toLowerCase();
        const levelFilter = document.getElementById('vid-bank-level-filter')?.value || '';
        const gradeFilter = document.getElementById('vid-bank-grade-filter')?.value || '';
        const modeFilter = document.getElementById('vid-bank-mode-filter')?.value || '';

        const videos = AdminState.cachedVideos.filter(vid => {
            const grades = Array.isArray(vid.grades) && vid.grades.length ? vid.grades : String(vid.grade || '').split(',').map(s => s.trim()).filter(Boolean);
            const modes = Array.isArray(vid.examModes) && vid.examModes.length ? vid.examModes : String(vid.examMode || '').split(',').map(s => s.trim()).filter(Boolean);
            if (levelFilter) {
                const ok = vid.levelGroup === levelFilter || grades.includes(levelFilter)
                    || (levelFilter === 'THCS' && grades.some(g => ['Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9'].includes(g)))
                    || (levelFilter === 'THPT' && grades.some(g => ['Lớp 10', 'Lớp 11', 'Lớp 12'].includes(g)));
                if (!ok) return false;
            }
            if (gradeFilter && !grades.includes(gradeFilter)) return false;
            if (modeFilter && !modes.includes(modeFilter)) return false;
            if (search && !`${vid.title || ''} ${vid.subject || ''} ${vid.description || ''}`.toLowerCase().includes(search)) return false;
            return true;
        });

        if (!videos.length) {
            grid.innerHTML = `<div class="col-span-full py-12 text-center text-slate-400 text-sm border-2 border-dashed border-slate-200 rounded-2xl">Không có video dạy học nào khớp với bộ lọc.</div>`;
            return;
        }

        grid.innerHTML = videos.map(vid => `
            <div class="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs flex flex-col">
                <div class="aspect-video bg-slate-900 overflow-hidden">${window.AddVideoModule ? AddVideoModule.buildPlayerHtml(vid) : ''}</div>
                <div class="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                        <div class="mb-1.5 inline-block px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">${escapeHtml(formatCategoryBadgeText(vid))}</div>
                        <h4 class="font-bold text-slate-900 text-sm line-clamp-2">${escapeHtml(vid.title)}</h4>
                        <p class="text-[11px] text-slate-400 mt-1">${escapeHtml(vid.createdAt || '')}</p>
                    </div>
                    <div class="pt-2 border-t border-slate-100 flex justify-end">
                        <button type="button" onclick="deleteTeachingVideo('${vid.id}')" class="py-1.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold">Xóa video</button>
                    </div>
                </div>
            </div>
        `).join('');
    }
};

const renderManagedVideosGrid = () => VideoBankModule.renderGrid();
const deleteTeachingVideo = (id) => showCustomConfirm('Xóa video', 'Xóa video dạy học này?', () => rtdb.ref(`videos/${id}`).remove());