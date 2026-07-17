// ID Vault Pro - Core Application Engine
// Built for Kenyan schools: CBC, 8-4-4, and future curricula
// Works offline, syncs when connected, serves every child

class IDVaultApp {
    constructor() {
        this.db = window.idVaultDB;
        this.currentUser = null;
        this.isOffline = !navigator.onLine;
        this.schoolProfile = null;
    }

    async init() {
        await this.db.init();
        await this.loadSchoolProfile();
        this.setupUI();
        this.registerServiceWorker();
        console.log('[ID Vault] App initialized for Kenyan education');
    }

    async registerServiceWorker() {
        if ('serviceWorker' in navigator) {
            try {
                const registration = await navigator.serviceWorker.register('/sw.js');
                console.log('[ID Vault] SW registered:', registration.scope);

                // Request notification permission for payment alerts
                if ('Notification' in window) {
                    Notification.requestPermission();
                }
            } catch (e) {
                console.log('[ID Vault] SW registration failed:', e);
            }
        }
    }

    // ==================== KENYAN EDUCATION SYSTEM ====================

    async loadSchoolProfile() {
        const profile = await this.db.db?.transaction('settings', 'readonly')
            .objectStore('settings').get('schoolProfile');

        if (profile) {
            this.schoolProfile = profile;
        } else {
            // Default Kenyan school profile
            this.schoolProfile = {
                name: 'Your School Name',
                type: 'secondary', // primary, secondary, university, tvet
                system: 'cbc', // cbc, 844, igcse, ib
                county: 'Nairobi',
                subCounty: 'Westlands',
                knecCode: '',
                tscCode: '',
                paybillNumber: '',
                contactPhone: '',
                contactEmail: '',
                principalName: '',
                logo: null,
                terms: [
                    { name: 'Term 1', start: '2026-01-05', end: '2026-04-04' },
                    { name: 'Term 2', start: '2026-04-27', end: '2026-08-07' },
                    { name: 'Term 3', start: '2026-08-31', end: '2026-11-27' }
                ],
                grades: this.getGradesForSystem('cbc'),
                streams: ['North', 'South', 'East', 'West'],
                subjects: ['Mathematics', 'English', 'Kiswahili', 'Science', 'Social Studies', 'CRE', 'IRE', 'Agriculture', 'Business Studies'],
                fees: {
                    day: 0,
                    boarding: 0,
                    idCard: 500,
                    replacement: 1000
                }
            };
        }
    }

    getGradesForSystem(system) {
        const systems = {
            cbc: ['PP1', 'PP2', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'],
            '844': ['Form 1', 'Form 2', 'Form 3', 'Form 4'],
            university: ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Year 6'],
            tvet: ['Certificate', 'Diploma', 'Higher Diploma'],
            igcse: ['Year 7', 'Year 8', 'Year 9', 'Year 10', 'Year 11', 'Year 12', 'Year 13'],
            ib: ['PYP 1-6', 'MYP 1-5', 'DP 1-2']
        };
        return systems[system] || systems.cbc;
    }

    // ==================== ID GENERATION ====================

    generateIDNumber(role, grade = null, stream = null) {
        const year = new Date().getFullYear();
        const prefix = {
            'Student': 'STU',
            'Staff': 'STF',
            'Teacher': 'TCH',
            'Parent': 'PAR',
            'Visitor': 'VIS',
            'Contractor': 'CTR',
            'Board Member': 'BOD'
        }[role] || 'ID';

        const gradeCode = grade ? grade.replace(/\s/g, '').substring(0, 3).toUpperCase() : '';
        const streamCode = stream ? stream.substring(0, 1) : '';
        const random = Math.floor(100 + Math.random() * 900);

        return `${prefix}-${year}-${gradeCode}${streamCode}-${random}`;
    }

    generateUPINumber() {
        // Unique Personal Identifier for Kenya
        // Format: KEN-YYYY-XXXXX (5 random digits)
        const year = new Date().getFullYear();
        const random = Math.floor(10000 + Math.random() * 90000);
        return `KEN-${year}-${random}`;
    }

    // ==================== BIOMETRIC HASHING ====================

    async hashFingerprint(fingerprintData) {
        // Convert fingerprint template to SHA-256 hash
        // Never store raw fingerprint images
        const encoder = new TextEncoder();
        const data = encoder.encode(fingerprintData);
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }

    // ==================== QR CODE GENERATION ====================

    generateQRData(idRecord) {
        // Create signed QR payload
        const payload = {
            v: 2, // version
            id: idRecord.id,
            name: idRecord.name,
            role: idRecord.role,
            grade: idRecord.grade,
            school: this.schoolProfile?.name || 'ID Vault',
            issued: idRecord.createdAt,
            expires: idRecord.validUntil,
            sig: this.generateSignature(idRecord) // HMAC signature
        };
        return JSON.stringify(payload);
    }

    generateSignature(record) {
        // Simple HMAC-like signature for demo
        // In production, use proper crypto with server key
        const data = record.id + record.name + record.createdAt;
        let hash = 0;
        for (let i = 0; i < data.length; i++) {
            const char = data.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash;
        }
        return Math.abs(hash).toString(16).substring(0, 16);
    }

    verifyQRSignature(qrData) {
        try {
            const payload = JSON.parse(qrData);
            const expectedSig = this.generateSignature({
                id: payload.id,
                name: payload.name,
                createdAt: payload.issued
            });
            return payload.sig === expectedSig;
        } catch (e) {
            return false;
        }
    }

    // ==================== NFC ENCRYPTION ====================

    encryptNFCPayload(idRecord) {
        // Simple XOR encryption for demo (replace with AES in production)
        const payload = JSON.stringify({
            id: idRecord.id,
            name: idRecord.name,
            role: idRecord.role,
            grade: idRecord.grade,
            expires: idRecord.validUntil
        });

        const key = 'IDVAULT2026'; // In production, use per-device key
        let encrypted = '';
        for (let i = 0; i < payload.length; i++) {
            encrypted += String.fromCharCode(payload.charCodeAt(i) ^ key.charCodeAt(i % key.length));
        }
        return btoa(encrypted);
    }

    decryptNFCPayload(encryptedData) {
        try {
            const key = 'IDVAULT2026';
            const payload = atob(encryptedData);
            let decrypted = '';
            for (let i = 0; i < payload.length; i++) {
                decrypted += String.fromCharCode(payload.charCodeAt(i) ^ key.charCodeAt(i % key.length));
            }
            return JSON.parse(decrypted);
        } catch (e) {
            return null;
        }
    }

    // ==================== M-PESA INTEGRATION ====================

    async initiateSTKPush(phone, amount, accountRef, idNumber) {
        if (this.isOffline) {
            // Queue for when online
            await this.db.queueForSync('MPESA_STK', { phone, amount, accountRef, idNumber });
            return { queued: true, message: 'Payment queued. Will process when online.' };
        }

        // In production, call your Node.js backend
        // For demo, simulate STK Push
        const formattedPhone = phone.startsWith('0') ? '254' + phone.substring(1) : phone;

        // Simulate API call
        return new Promise((resolve) => {
            setTimeout(() => {
                const txId = 'MPESA-' + Date.now();
                const payment = {
                    txId,
                    phone: formattedPhone,
                    amount: parseInt(amount),
                    accountReference: accountRef,
                    idNumber,
                    status: 'pending',
                    timestamp: new Date().toISOString()
                };

                this.db.db?.transaction('payments', 'readwrite')
                    .objectStore('payments').put(payment);

                resolve({
                    success: true,
                    merchantRequestId: 'MR-' + Date.now(),
                    checkoutRequestId: 'CO-' + Date.now(),
                    message: 'STK Push sent to ' + formattedPhone
                });
            }, 1500);
        });
    }

    async confirmPayment(checkoutRequestId) {
        // Simulate M-Pesa callback confirmation
        const tx = this.db.db?.transaction('payments', 'readwrite');
        const store = tx?.objectStore('payments');

        // Find payment by checkout request ID
        const all = await store?.getAll();
        const payment = all?.find(p => p.checkoutRequestId === checkoutRequestId);

        if (payment) {
            payment.status = 'completed';
            payment.mpesaReceiptNumber = 'MK' + Math.floor(Math.random() * 10000000);
            await store.put(payment);

            // Activate the ID
            if (payment.idNumber) {
                await this.db.updateID(payment.idNumber, { status: 'active', paymentStatus: 'paid' });
            }

            return { success: true, receipt: payment.mpesaReceiptNumber };
        }
        return { success: false, error: 'Payment not found' };
    }

    // ==================== ATTENDANCE ====================

    async takeAttendance(idNumber, status = 'present') {
        const idRecord = await this.db.getID(idNumber);
        if (!idRecord) return { success: false, error: 'ID not found' };
        if (idRecord.status !== 'active') return { success: false, error: 'ID not active' };

        const attendance = await this.db.markAttendance(idNumber, status);

        // Log verification
        await this.db.logVerification(idNumber, 'attendance', true, {
            grade: idRecord.grade,
            stream: idRecord.stream,
            method: 'manual'
        });

        return { success: true, attendance };
    }

    async getDailyAttendance(date = null) {
        const targetDate = date || new Date().toISOString().split('T')[0];
        const records = await this.db.getAttendance(targetDate);

        // Enrich with student details
        const enriched = [];
        for (const record of records) {
            const idRecord = await this.db.getID(record.idNumber);
            if (idRecord) {
                enriched.push({
                    ...record,
                    name: idRecord.name,
                    grade: idRecord.grade,
                    stream: idRecord.stream,
                    photo: idRecord.photo
                });
            }
        }

        return enriched;
    }

    async getClassAttendance(grade, stream, date = null) {
        const all = await this.getDailyAttendance(date);
        return all.filter(a => a.grade === grade && a.stream === stream);
    }

    // ==================== REPORTS ====================

    async generateAttendanceReport(startDate, endDate, filters = {}) {
        const stats = await this.db.getAttendanceStats(startDate, endDate);
        const ids = await this.db.getAllIDs(filters);

        const report = {
            generatedAt: new Date().toISOString(),
            period: { start: startDate, end: endDate },
            school: this.schoolProfile?.name,
            summary: stats,
            byGrade: {},
            byStream: {},
            byGender: {},
            details: []
        };

        // Group by grade
        for (const id of ids) {
            if (!report.byGrade[id.grade]) report.byGrade[id.grade] = { present: 0, absent: 0, late: 0, total: 0 };
            if (!report.byStream[id.stream]) report.byStream[id.stream] = { present: 0, absent: 0, late: 0, total: 0 };
            if (!report.byGender[id.gender]) report.byGender[id.gender] = { present: 0, absent: 0, late: 0, total: 0 };
        }

        return report;
    }

    async exportReport(format, data) {
        if (format === 'csv') {
            return this.db.exportToCSV('attendance');
        } else if (format === 'json') {
            return this.db.exportToJSON('attendance');
        } else if (format === 'pdf') {
            // Generate PDF using jsPDF (loaded in page)
            return this.generatePDF(data);
        }
    }

    generatePDF(data) {
        // Will be implemented with jsPDF in the page context
        return { type: 'pdf', data: data };
    }

    // ==================== UI HELPERS ====================

    setupUI() {
        // Show offline indicator
        this.updateOnlineStatus();
        window.addEventListener('online', () => this.updateOnlineStatus());
        window.addEventListener('offline', () => this.updateOnlineStatus());
    }

    updateOnlineStatus() {
        this.isOffline = !navigator.onLine;
        const indicator = document.getElementById('offline-indicator');
        if (indicator) {
            indicator.style.display = this.isOffline ? 'flex' : 'none';
            indicator.textContent = this.isOffline ? '⚠️ Offline Mode — Data saved locally' : '';
        }
    }

    showToast(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.innerHTML = `
            <i class="fas ${type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-times-circle' : type === 'warning' ? 'fa-exclamation-triangle' : 'fa-info-circle'}"></i>
            <span>${message}</span>
        `;
        toast.style.cssText = `
            position: fixed; bottom: 80px; left: 50%; transform: translateX(-50%);
            background: ${type === 'success' ? 'var(--success)' : type === 'error' ? 'var(--danger)' : type === 'warning' ? 'var(--warning)' : 'var(--info)'};
            color: white; padding: 1rem 1.5rem; border-radius: 12px;
            display: flex; align-items: center; gap: 0.75rem; z-index: 9999;
            font-weight: 600; box-shadow: 0 10px 30px rgba(0,0,0,0.3);
            animation: slideUp 0.3s ease-out;
        `;
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 4000);
    }

    formatPhone(phone) {
        // Format Kenyan phone numbers
        let cleaned = phone.replace(/\D/g, '');
        if (cleaned.startsWith('0')) cleaned = '254' + cleaned.substring(1);
        if (cleaned.startsWith('+')) cleaned = cleaned.substring(1);
        if (!cleaned.startsWith('254')) cleaned = '254' + cleaned;
        return cleaned;
    }

    formatCurrency(amount) {
        return 'KES ' + amount.toLocaleString('en-KE');
    }

    formatDate(date) {
        return new Date(date).toLocaleDateString('en-KE', {
            year: 'numeric', month: 'short', day: 'numeric'
        });
    }

    // ==================== DEMO DATA ====================

    async seedDemoData() {
        const count = await this.db.db?.transaction('id_records', 'readonly')
            .objectStore('id_records').count();

        if (count > 0) return; // Already has data

        const demoStudents = [
            { id: 'STU-2026-GR4N-101', name: 'John Kamau', role: 'Student', grade: 'Grade 4', stream: 'North', gender: 'Male', phone: '254712345678', status: 'active', parentName: 'Mary Kamau', parentPhone: '254723456789' },
            { id: 'STU-2026-GR4N-102', name: 'Amina Ochieng', role: 'Student', grade: 'Grade 4', stream: 'North', gender: 'Female', phone: '254712345679', status: 'active', parentName: 'James Ochieng', parentPhone: '254723456790' },
            { id: 'STU-2026-GR5S-201', name: 'David Kimani', role: 'Student', grade: 'Grade 5', stream: 'South', gender: 'Male', phone: '254712345680', status: 'active', parentName: 'Grace Kimani', parentPhone: '254723456791' },
            { id: 'STU-2026-GR6E-301', name: 'Sarah Wanjiru', role: 'Student', grade: 'Grade 6', stream: 'East', gender: 'Female', phone: '254712345681', status: 'active', parentName: 'Peter Wanjiru', parentPhone: '254723456792' },
            { id: 'STU-2026-GR7W-401', name: 'Michael Omondi', role: 'Student', grade: 'Grade 7', stream: 'West', gender: 'Male', phone: '254712345682', status: 'pending', parentName: 'Anne Omondi', parentPhone: '254723456793' },
            { id: 'STU-2026-GR8N-501', name: 'Grace Njeri', role: 'Student', grade: 'Grade 8', stream: 'North', gender: 'Female', phone: '254712345683', status: 'active', parentName: 'John Njeri', parentPhone: '254723456794' },
            { id: 'STU-2026-GR9S-601', name: 'James Kipchoge', role: 'Student', grade: 'Grade 9', stream: 'South', gender: 'Male', phone: '254712345684', status: 'active', parentName: 'Faith Kipchoge', parentPhone: '254723456795' },
            { id: 'STF-2026-TCH-001', name: 'Teacher Peter Njoroge', role: 'Teacher', grade: 'Grade 4', stream: 'North', gender: 'Male', phone: '254712345685', status: 'active', subject: 'Mathematics', tscNumber: 'TSC-123456' },
            { id: 'STF-2026-TCH-002', name: 'Teacher Jane Akinyi', role: 'Teacher', grade: 'Grade 5', stream: 'South', gender: 'Female', phone: '254712345686', status: 'active', subject: 'English', tscNumber: 'TSC-123457' },
            { id: 'STF-2026-ADM-001', name: 'Principal James Mwangi', role: 'Staff', grade: null, stream: null, gender: 'Male', phone: '254712345687', status: 'active', position: 'Principal' },
        ];

        for (const student of demoStudents) {
            student.createdAt = new Date().toISOString();
            student.validUntil = '2027-12-31';
            student.synced = true;
            student.localOnly = false;
            await this.db.addID(student);
        }

        // Seed some attendance
        const today = new Date().toISOString().split('T')[0];
        for (const student of demoStudents.filter(s => s.status === 'active')) {
            await this.db.markAttendance(student.id, Math.random() > 0.1 ? 'present' : 'late');
        }

        // Seed some payments
        const payments = [
            { txId: 'MPESA-001', phone: '254723456789', amount: 500, status: 'completed', idNumber: 'STU-2026-GR4N-101', accountReference: 'ID-FEE-2026', timestamp: new Date().toISOString() },
            { txId: 'MPESA-002', phone: '254723456790', amount: 500, status: 'completed', idNumber: 'STU-2026-GR4N-102', accountReference: 'ID-FEE-2026', timestamp: new Date().toISOString() },
            { txId: 'MPESA-003', phone: '254723456793', amount: 500, status: 'pending', idNumber: 'STU-2026-GR7W-401', accountReference: 'ID-FEE-2026', timestamp: new Date().toISOString() },
        ];

        for (const payment of payments) {
            const tx = this.db.db?.transaction('payments', 'readwrite');
            await tx?.objectStore('payments').put(payment);
        }

        console.log('[ID Vault] Demo data seeded');
    }
}

// Global instance
const idVaultApp = new IDVaultApp();

if (typeof window !== 'undefined') {
    window.idVaultApp = idVaultApp;
    window.IDVaultApp = IDVaultApp;
}
