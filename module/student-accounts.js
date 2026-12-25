const StudentAccountsModule = {
    getMyStudents() {
        const myPid = String(AdminState.currentAdminSession?.privateId || '').toUpperCase();
        if (!myPid) return [];
        return Object.values(AdminState.studentsMap || {})
            .filter(s => s && String(s.adminPrivateId || '').toUpperCase() === myPid)
            .sort((a, b) => (b.createdAtTs || 0) - (a.createdAtTs || 0));
    },

    getLiveStatus(stu) {
        const key = encodeStudentKey(stu.adminPrivateId, stu.user);
        const hb = AdminState.studentHeartbeatsMap[key];
        const now = getEstimatedServerNow();
        const isOnline = Boolean(hb && hb.status === 'online' && (now - (Number(hb.lastSeen) || 0)) <= STUDENT_ONLINE_WINDOW_MS);
        if (!isOnline) return { isOnline: false, isTesting: false, badge: `<span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[11px] font-bold">Ngoại tuyến</span>`, text: 'Ngoại tuyến' };
        if (hb.currentView === 'exam-room') return { isOnline: true, isTesting: true, badge: `<span class="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[11px] font-bold">Đang làm bài</span>`, text: `Đang làm bài "${hb.examTitle || ''}"` };
        return { isOnline: true, isTesting: false, badge: `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">Đang online</span>`, text: 'Đang trực tuyến' };
    },

    renderList() {
        const container = document.getElementById('managed-students-list');
        if (!container) return;
        const filter = document.getElementById('stu-status-filter')?.value || 'all';
        const list = this.getMyStudents();
        document.getElementById('badge-students-count').textContent = list.length;

        const enriched = list.map(stu => ({ stu, live: this.getLiveStatus(stu) }));
        document.getElementById('stu-online-count').textContent = enriched.filter(x => x.live.isOnline).length;
        document.getElementById('stu-testing-count').textContent = enriched.filter(x => x.live.isTesting).length;

        const filtered = enriched.filter(({ live }) => filter === 'online' ? live.isOnline : (filter === 'testing' ? live.isTesting : (filter === 'offline' ? !live.isOnline : true)));
        if (!filtered.length) {
            container.innerHTML = `<div class="bg-slate-50 rounded-2xl border border-dashed border-slate-300 p-10 text-center text-slate-500 text-xs">Chưa có học sinh nào khớp bộ lọc.</div>`;
            return;
        }
        container.innerHTML = filtered.map(({ stu, live }) => `
            <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <div class="flex items-center gap-2 flex-wrap"><span class="font-bold text-sm">${escapeHtml(stu.fullName)}</span>${live.badge}<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-mono font-bold">${escapeHtml(stu.adminPrivateId)}</span></div>
                    <div class="text-xs text-indigo-700 mt-1">${escapeHtml(live.text)}</div>
                    <div class="text-xs text-slate-600 mt-1 font-mono">TK: <strong>${escapeHtml(stu.user)}</strong> • MK: <strong>${escapeHtml(stu.pass)}</strong></div>
                </div>
                <div class="flex items-center gap-1.5">
                    <button type="button" onclick="toggleDisableStudentAccount('${escapeHtml(stu.id)}')" class="px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold">${stu.disabled ? 'Bật lại' : 'Khóa'}</button>
                    <button type="button" onclick="deleteStudentAccount('${escapeHtml(stu.id)}')" class="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold">Xóa</button>
                </div>
            </div>
        `).join('');
    }
};

const generateRandomStudentPassword = () => { document.getElementById('new-stu-password').value = Math.random().toString(36).slice(2, 8); };
const handleCreateStudentAccount = async (e) => {
    e.preventDefault();
    const myPid = String(AdminState.currentAdminSession?.privateId || '').toUpperCase();
    const fullName = document.getElementById('new-stu-fullname').value.trim();
    const user = document.getElementById('new-stu-username').value.trim();
    const pass = document.getElementById('new-stu-password').value.trim();
    if (!myPid || !fullName || !user || !pass) return;
    await rtdb.ref(`students/${encodeStudentKey(myPid, user)}`).set({
        id: 'stu_' + Date.now(), fullName, user, pass, adminPrivateId: myPid,
        createdByAdmin: AdminState.currentAdminSession.user, disabled: false,
        createdAtTs: Date.now(), createdAt: new Date().toLocaleString('vi-VN')
    });
    e.target.reset();
    showToast(`Đã cấp tài khoản "${user}"!`, 'success');
};
const findStudentKey = (id) => Object.entries(AdminState.studentsMap || {}).find(([, v]) => v?.id === id)?.[0];
const toggleDisableStudentAccount = async (id) => { const k = findStudentKey(id); if (k) await rtdb.ref(`students/${k}/disabled`).set(!AdminState.studentsMap[k].disabled); };
const deleteStudentAccount = (id) => { const k = findStudentKey(id); if (k) showCustomConfirm('Xóa tài khoản', 'Xóa tài khoản học sinh này?', () => rtdb.ref(`students/${k}`).remove()); };
const renderManagedStudentsList = () => StudentAccountsModule.renderList();