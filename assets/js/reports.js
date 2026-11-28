"use strict";

document.addEventListener("DOMContentLoaded", function () {
    const CLIENTS_KEY = "clientflow_clients_v1";
    const TASKS_KEY = "clientflow_tasks_v1";
    const FORMAT = "clientflow-backup";
    const STAGES = ["Intake", "Kickoff", "Requirements", "In Progress", "Completed"];
    const STATUSES = ["Not Started", "In Progress", "Blocked", "Completed"];
    const PRIORITIES = ["Low", "Medium", "High"];
    const STEP_IDS = ["intake", "discovery", "assets", "kickoff", "scope", "plan", "review", "handover"];
    const $ = id => document.getElementById(id);
    let pendingImport = null;

    function message(text, error = false) {
        $("report-message").textContent = text;
        $("report-message").classList.toggle("error", error);
    }

    function isDate(value) {
        if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const date = new Date(value + "T00:00:00");
        return !Number.isNaN(date.getTime()) &&
            date.getFullYear() === Number(value.slice(0, 4)) &&
            date.getMonth() + 1 === Number(value.slice(5, 7)) &&
            date.getDate() === Number(value.slice(8, 10));
    }

    function validateData(data) {
        if (!data || !Array.isArray(data.clients) || !Array.isArray(data.tasks)) {
            throw new Error("Backup must contain clients and tasks arrays.");
        }
        if (data.clients.length > 10000 || data.tasks.length > 30000) {
            throw new Error("This backup exceeds the supported record count.");
        }
        const clients = data.clients;
        const tasks = data.tasks;
        const clientIds = new Set();
        const taskIds = new Set();
        const templateKeys = new Set();
        for (const c of clients) {
            if (!c || typeof c !== "object" ||
                typeof c.id !== "string" || !c.id || clientIds.has(c.id) ||
                typeof c.company !== "string" || !c.company.trim() ||
                typeof c.contact !== "string" || !c.contact.trim() ||
                typeof c.email !== "string" || !c.email.trim() ||
                typeof c.service !== "string" || !c.service.trim() ||
                !STAGES.includes(c.stage) || !isDate(c.startDate)) {
                throw new Error("Client records have invalid or duplicate fields.");
            }
            clientIds.add(c.id);
        }
        for (const t of tasks) {
            if (!t || typeof t !== "object" ||
                typeof t.id !== "string" || !t.id || taskIds.has(t.id) ||
                !clientIds.has(t.clientId) ||
                typeof t.title !== "string" || !t.title.trim() ||
                typeof t.owner !== "string" || !t.owner.trim() ||
                !isDate(t.dueDate) || !STATUSES.includes(t.status) ||
                !PRIORITIES.includes(t.priority) ||
                (t.description != null && typeof t.description !== "string")) {
                throw new Error("Task records contain invalid data, duplicate IDs, or missing clients.");
            }
            if (t.templateStepId != null) {
                if (!STEP_IDS.includes(t.templateStepId)) {
                    throw new Error("Unknown checklist step in imported tasks.");
                }
                const key = t.clientId + ":" + t.templateStepId;
                if (templateKeys.has(key)) throw new Error("Duplicate checklist step for a client.");
                templateKeys.add(key);
            }
            taskIds.add(t.id);
        }
        return {clients, tasks};
    }

    function readData() {
        const clients = JSON.parse(localStorage.getItem(CLIENTS_KEY) || "[]");
        const tasks = JSON.parse(localStorage.getItem(TASKS_KEY) || "[]");
        return validateData({clients, tasks});
    }

    function localDay() {
        const d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
            "-" + String(d.getDate()).padStart(2, "0");
    }

    function plusDays(days) {
        const d = new Date();
        d.setDate(d.getDate() + days);
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
            "-" + String(d.getDate()).padStart(2, "0");
    }

    function td(row, value) {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        row.appendChild(cell);
    }

    function renderReports() {
        let clients, tasks;
        try {
            ({clients, tasks} = readData());
        } catch (error) {
            message("Unable to load reports: " + error.message, true);
            return;
        }
        message("");
        const today = localDay();
        const soon = plusDays(7);
        const completed = tasks.filter(t => t.status === "Completed");
        const overdue = tasks.filter(t => t.status !== "Completed" && t.dueDate < today);
        const blocked = tasks.filter(t => t.status === "Blocked");
        const atRisk = new Set(overdue.map(t => t.clientId));

        $("report-total-clients").textContent = clients.length;
        $("report-completed-clients").textContent = clients.filter(c => c.stage === "Completed").length;
        $("report-overdue-tasks").textContent = overdue.length;
        $("report-task-rate").textContent = (tasks.length ? Math.round(completed.length * 100 / tasks.length) : 0) + "%";
        $("report-blocked").textContent = blocked.length;
        $("report-due-soon").textContent = tasks.filter(t => t.status !== "Completed" && t.dueDate >= today && t.dueDate <= soon).length;
        $("report-clients-at-risk").textContent = atRisk.size;

        const statusBody = $("report-status-body");
        statusBody.replaceChildren();
        for (const status of STATUSES) {
            const row = document.createElement("tr");
            td(row, status);
            td(row, tasks.filter(t => t.status === status).length);
            statusBody.appendChild(row);
        }

        const clientBody = $("report-client-body");
        clientBody.replaceChildren();
        for (const client of [...clients].sort((a, b) => a.company.localeCompare(b.company))) {
            const assigned = tasks.filter(t => t.clientId === client.id);
            const done = assigned.filter(t => t.status === "Completed").length;
            const late = assigned.filter(t => t.status !== "Completed" && t.dueDate < today).length;
            const checklistDone = STEP_IDS.filter(id => assigned.some(t => t.templateStepId === id && t.status === "Completed")).length;
            const row = document.createElement("tr");
            for (const value of [client.company, client.stage, assigned.length, done, late, checklistDone + "/8"]) td(row, value);
            clientBody.appendChild(row);
        }
        $("report-empty").hidden = clients.length !== 0;
    }

    function timestamp() {
        const d = new Date();
        return localDay() + "_" + String(d.getHours()).padStart(2, "0") +
            String(d.getMinutes()).padStart(2, "0") + String(d.getSeconds()).padStart(2, "0");
    }

    function download(filename, content, mime) {
        const blob = new Blob([content], {type: mime});
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    function exportJSON(data, prefix = "clientflow-backup") {
        download(prefix + "_" + timestamp() + ".json",
            JSON.stringify({format: FORMAT, version: 1, exportedAt: new Date().toISOString(), ...data}, null, 2),
            "application/json");
    }

    function csvValue(value) {
        let text = value == null ? "" : String(value);
        if (/^[=+\-@\t\r]/.test(text.trimStart())) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
    }

    function exportCSV(kind) {
        const data = readData();
        const clientsById = new Map(data.clients.map(c => [c.id, c.company]));
        const columns = kind === "clients"
            ? ["Company", "Contact", "Email", "Service", "Start Date", "Stage", "Client ID"]
            : ["Task", "Client", "Owner", "Due Date", "Priority", "Status", "Description", "Checklist Step", "Task ID"];
        const rows = kind === "clients"
            ? data.clients.map(c => [c.company, c.contact, c.email, c.service, c.startDate, c.stage, c.id])
            : data.tasks.map(t => [t.title, clientsById.get(t.clientId) || "", t.owner, t.dueDate, t.priority, t.status, t.description || "", t.templateStepId || "", t.id]);
        const csv = [columns, ...rows].map(row => row.map(csvValue).join(",")).join("\r\n");
        download("clientflow-" + kind + "_" + timestamp() + ".csv", "\uFEFF" + csv, "text/csv;charset=utf-8");
    }

    function safeExport(action) {
        try { action(); message("Download started. Check your browser Downloads folder."); }
        catch (error) { message("Export failed: " + error.message, true); }
    }

    async function previewImport() {
        pendingImport = null;
        $("report-import-apply").disabled = true;
        const file = $("report-import-file").files[0];
        if (!file) { $("report-import-preview").textContent = "No file selected."; return; }
        if (file.size > 5 * 1024 * 1024) {
            $("report-import-preview").textContent = "File too large (limit 5 MB).";
            return;
        }
        try {
            const payload = JSON.parse(await file.text());
            if (payload.format !== FORMAT || payload.version !== 1) {
                throw new Error("Not a supported ClientFlow JSON backup.");
            }
            pendingImport = validateData(payload);
            $("report-import-preview").textContent = "Validated: " + pendingImport.clients.length +
                " clients and " + pendingImport.tasks.length + " tasks. Import will replace current browser data.";
            $("report-import-apply").disabled = false;
            message("Backup file validated. Export current data before replacing it.");
        } catch (error) {
            $("report-import-preview").textContent = "Invalid backup: " + error.message;
            message("No existing data has been changed.", true);
        }
    }

    function applyImport() {
        if (!pendingImport) return;
        let existing;
        try { existing = readData(); }
        catch (error) { message("Cannot create a safe pre-import backup: " + error.message, true); return; }
        if (!window.confirm("Replace all locally saved clients and tasks? A pre-import backup download will start first.")) return;
        try { exportJSON(existing, "clientflow-before-import"); }
        catch (error) { message("Could not prepare backup: " + error.message, true); return; }
        if (!window.confirm("Verify the pre-import backup is saved in Downloads. Continue replacing browser data?")) return;
        let oldClients, oldTasks;
        try {
            oldClients = localStorage.getItem(CLIENTS_KEY);
            oldTasks = localStorage.getItem(TASKS_KEY);
            localStorage.setItem(CLIENTS_KEY, JSON.stringify(pendingImport.clients));
            localStorage.setItem(TASKS_KEY, JSON.stringify(pendingImport.tasks));
        } catch (error) {
            try {
                if (oldClients == null) localStorage.removeItem(CLIENTS_KEY);
                else localStorage.setItem(CLIENTS_KEY, oldClients);
                if (oldTasks == null) localStorage.removeItem(TASKS_KEY);
                else localStorage.setItem(TASKS_KEY, oldTasks);
                message("Import failed. Original data restored. " + error.message, true);
            } catch (restoreError) {
                message("Import failed and automatic restoration also failed. Restore your downloaded JSON backup.", true);
            }
            return;
        }
        window.location.reload();
    }

    $("report-export-json").addEventListener("click", () => safeExport(() => exportJSON(readData())));
    $("report-backup-again").addEventListener("click", () => safeExport(() => exportJSON(readData())));
    $("report-clients-csv").addEventListener("click", () => safeExport(() => exportCSV("clients")));
    $("report-tasks-csv").addEventListener("click", () => safeExport(() => exportCSV("tasks")));
    $("report-import-file").addEventListener("change", previewImport);
    $("report-import-apply").addEventListener("click", applyImport);
    document.querySelector('[data-tab="reports"]').addEventListener("click", renderReports);
    window.addEventListener("clientflow:clients-changed", renderReports);
    window.addEventListener("clientflow:tasks-changed", renderReports);
    renderReports();
});

// Version 0.6: append-only bulk CSV import.
// Independent of the destructive JSON restore function.

document.addEventListener("DOMContentLoaded", function () {
    const CLIENTS_KEY = "clientflow_clients_v1";
    const TASKS_KEY = "clientflow_tasks_v1";
    const RESULT_KEY = "clientflow_bulk_result_v1";

    const MAX_FILE_BYTES = 2 * 1024 * 1024;
    const MAX_CLIENT_ROWS = 2000;
    const MAX_TASK_ROWS = 5000;

    const stages = new Set([
        "Intake", "Kickoff", "Requirements",
        "In Progress", "Completed"
    ]);

    const services = new Set([
        "Website Development", "Web Application", "SEO",
        "Digital Marketing", "IT Support", "Other"
    ]);

    const statuses = new Set([
        "Not Started", "In Progress", "Blocked", "Completed"
    ]);

    const priorities = new Set([
        "Low", "Medium", "High"
    ]);

    const $ = id => document.getElementById(id);

    let pending = null;

    function info(message, error = false) {
        const target = $("bulk-import-preview");

        target.textContent = message;
        target.classList.toggle("bulk-error", error);
    }

    function resetPreview() {
        pending = null;
        $("bulk-import-apply").disabled = true;

        info(
            "Select one or both CSV files, then click Preview Import."
        );
    }

    function validDate(value) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
            return false;
        }

        const [year, month, day] = value.split("-").map(Number);

        if (year < 2000 || year > 2100) return false;

        const date = new Date(year, month - 1, day);

        return date.getFullYear() === year &&
            date.getMonth() + 1 === month &&
            date.getDate() === day;
    }

    function keyEmail(email) {
        return String(email || "").trim().toLowerCase();
    }

    function validEmail(email) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
            email.length <= 150;
    }

    // Supports quoted commas, escaped quotes,
    // CRLF line endings and quoted newlines.

    function parseCSV(text, name, expectedHeaders, maxRows) {
        const source = text.replace(/^\uFEFF/, "");
        const records = [];

        let record = [];
        let field = "";
        let state = "start";
        let rowNo = 1;
        let recordStart = 1;

        function appendField() {
            record.push(field.trim());
            field = "";
            state = "start";
        }

        function appendRecord() {
            appendField();

            if (record.some(value => value !== "")) {
                records.push({
                    line: recordStart,
                    cells: record
                });
            }

            record = [];
            recordStart = rowNo + 1;
        }

        for (let i = 0; i < source.length; i++) {
            const ch = source[i];

            if (state === "quoted") {
                if (ch === '"') {
                    if (source[i + 1] === '"') {
                        field += '"';
                        i++;
                    } else {
                        state = "after-quote";
                    }
                } else {
                    field += ch;

                    if (
                        ch === "\n" ||
                        (ch === "\r" && source[i + 1] !== "\n")
                    ) {
                        rowNo++;
                    }
                }

                continue;
            }

            if (ch === ",") {
                appendField();

            } else if (ch === "\n" || ch === "\r") {
                if (ch === "\r" && source[i + 1] === "\n") {
                    i++;
                }

                appendRecord();
                rowNo++;

            } else if (ch === '"') {
                if (state !== "start") {
                    throw new Error(
                        `${name}: unexpected quote near line ${rowNo}.`
                    );
                }

                state = "quoted";

            } else if (state === "after-quote") {
                if (ch !== " " && ch !== "\t") {
                    throw new Error(
                        `${name}: unexpected characters near line ${rowNo}.`
                    );
                }

            } else {
                field += ch;
                state = "plain";
            }
        }

        if (state === "quoted") {
            throw new Error(
                `${name}: unfinished quoted field.`
            );
        }

        if (record.length || field || state === "after-quote") {
            appendRecord();
        }

        if (!records.length) {
            throw new Error(`${name}: CSV is empty.`);
        }

        const headers = records.shift().cells.map(
            h => h.toLowerCase().replace(/\s+/g, "")
        );

        if (new Set(headers).size !== headers.length) {
            throw new Error(
                `${name}: duplicate column headers.`
            );
        }

        for (const required of expectedHeaders) {
            if (!headers.includes(required)) {
                throw new Error(
                    `${name}: missing column ${required}.`
                );
            }
        }

        if (records.length > maxRows) {
            throw new Error(
                `${name}: maximum ${maxRows} data rows.`
            );
        }

        return records.map(record => {
            if (record.cells.length !== headers.length) {
                throw new Error(
                    `${name}: line ${record.line} has ` +
                    `${record.cells.length} columns; ` +
                    `expected ${headers.length}.`
                );
            }

            const fields = {};

            headers.forEach((header, index) => {
                fields[header] = record.cells[index];
            });

            return {
                fields,
                line: record.line
            };
        });
    }

    async function readCSV(file, name, headers, maxRows) {
        if (!file) return [];

        if (file.size > MAX_FILE_BYTES) {
            throw new Error(
                `${name}: file must be at most 2 MB.`
            );
        }

        if (!/\.csv$/i.test(file.name)) {
            throw new Error(
                `${name}: please select a .csv file.`
            );
        }

        return parseCSV(
            await file.text(),
            name,
            headers,
            maxRows
        );
    }

    function existingData() {
        const rawClients = localStorage.getItem(CLIENTS_KEY);
        const rawTasks = localStorage.getItem(TASKS_KEY);

        const clients = JSON.parse(rawClients || "[]");
        const tasks = JSON.parse(rawTasks || "[]");

        if (!Array.isArray(clients) || !Array.isArray(tasks)) {
            throw new Error(
                "Existing browser data has an unexpected format."
            );
        }

        const clientIds = new Set();

        for (const client of clients) {
            if (
                !client ||
                typeof client.id !== "string" ||
                !client.id ||
                clientIds.has(client.id) ||
                typeof client.email !== "string" ||
                typeof client.company !== "string" ||
                !client.company.trim()
            ) {
                throw new Error(
                    "Existing client data is invalid. " +
                    "Export a backup before investigating."
                );
            }

            clientIds.add(client.id);
        }

        const taskIds = new Set();

        for (const task of tasks) {
            if (
                !task ||
                typeof task.id !== "string" ||
                !task.id ||
                taskIds.has(task.id) ||
                !clientIds.has(task.clientId)
            ) {
                throw new Error(
                    "Existing tasks contain invalid client references."
                );
            }

            taskIds.add(task.id);
        }

        return {
            rawClients,
            rawTasks,
            clients,
            tasks
        };
    }

    function normalizedTaskKey(task) {
        return [
            task.clientId,
            String(task.title).trim().toLowerCase(),
            String(task.owner).trim().toLowerCase(),
            task.dueDate
        ].join("\u001f");
    }

    function makePlan(existing, clientRows, taskRows) {
        const plannedClients = [];
        const plannedTasks = [];
        const errors = [];

        let duplicateClients = 0;
        let duplicateTasks = 0;

        const byEmail = new Map();

        const allIds = new Set([
            ...existing.clients.map(c => c.id),
            ...existing.tasks.map(t => t.id)
        ]);

        const allTasks = new Set(
            existing.tasks.map(normalizedTaskKey)
        );

        const now = new Date().toISOString();

        function nextId(prefix) {
            let id;

            do {
                id = prefix +
                    Date.now().toString(36) +
                    "_" +
                    Math.random().toString(36).slice(2, 11);
            } while (allIds.has(id));

            allIds.add(id);

            return id;
        }

        function addError(type, row, reason) {
            errors.push(
                `${type} line ${row}: ${reason}`
            );
        }

        // An ambiguous email cannot be used to link tasks.

        for (const client of existing.clients) {
            const email = keyEmail(client.email);

            if (byEmail.has(email)) {
                byEmail.set(email, null);
            } else {
                byEmail.set(email, client);
            }
        }

        for (const {fields: clientRow, line} of clientRows) {
            const email = keyEmail(clientRow.email);

            if (
                !clientRow.company ||
                clientRow.company.length > 100 ||
                !clientRow.contact ||
                clientRow.contact.length > 100 ||
                !validEmail(email) ||
                !services.has(clientRow.service) ||
                !validDate(clientRow.startdate) ||
                !stages.has(clientRow.stage)
            ) {
                addError(
                    "Clients",
                    line,
                    "invalid company, contact, email, " +
                    "service, date, or stage."
                );

                continue;
            }

            if (byEmail.has(email)) {
                const match = byEmail.get(email);

                if (
                    !match ||
                    String(match.company).trim().toLowerCase() !==
                    clientRow.company.toLowerCase()
                ) {
                    addError(
                        "Clients",
                        line,
                        "email is associated with another " +
                        "or ambiguous client."
                    );
                } else {
                    duplicateClients++;
                }

                continue;
            }

            const client = {
                id: nextId("client_"),
                company: clientRow.company,
                contact: clientRow.contact,
                email,
                service: clientRow.service,
                startDate: clientRow.startdate,
                stage: clientRow.stage,
                createdAt: now
            };

            byEmail.set(email, client);
            plannedClients.push(client);
        }

        for (const {fields: taskRow, line} of taskRows) {
            const email = keyEmail(taskRow.clientemail);
            const title = taskRow.title || "";
            const owner = taskRow.owner || "";
            const description = taskRow.description || "";

            if (
                !validEmail(email) ||
                !title ||
                title.length > 120 ||
                !owner ||
                owner.length > 100 ||
                !validDate(taskRow.duedate) ||
                !priorities.has(taskRow.priority) ||
                !statuses.has(taskRow.status) ||
                description.length > 500
            ) {
                addError(
                    "Tasks",
                    line,
                    "invalid email, title, owner, date, " +
                    "priority, status, or description."
                );

                continue;
            }

            if (!byEmail.has(email)) {
                addError(
                    "Tasks",
                    line,
                    "unknown client email. Include that " +
                    "client in the Clients CSV."
                );

                continue;
            }

            const client = byEmail.get(email);

            if (!client) {
                addError(
                    "Tasks",
                    line,
                    "client email matches multiple records."
                );

                continue;
            }

            const task = {
                id: nextId("task_"),
                clientId: client.id,
                title,
                owner,
                description,
                dueDate: taskRow.duedate,
                priority: taskRow.priority,
                status: taskRow.status,
                createdAt: now,
                updatedAt: now
            };

            const signature = normalizedTaskKey(task);

            if (allTasks.has(signature)) {
                duplicateTasks++;

            } else {
                allTasks.add(signature);
                plannedTasks.push(task);
            }
        }

        if (errors.length) {
            throw new Error(
                `${errors.length} problem(s) detected. ` +
                "Nothing has been imported:\n" +
                errors.slice(0, 6).join("\n") +
                (errors.length > 6
                    ? "\nAdditional errors were found."
                    : "")
            );
        }

        return {
            plannedClients,
            plannedTasks,
            duplicateClients,
            duplicateTasks,
            rawClients: existing.rawClients,
            rawTasks: existing.rawTasks
        };
    }

    async function previewImport() {
        pending = null;
        $("bulk-import-apply").disabled = true;

        const clientFile = $("bulk-clients-file").files[0];
        const taskFile = $("bulk-tasks-file").files[0];

        if (!clientFile && !taskFile) {
            info("Choose at least one CSV file.", true);
            return;
        }

        $("bulk-import-preview-button").disabled = true;

        info("Checking CSV records and matching tasks...");

        try {
            const clients = await readCSV(
                clientFile,
                "Clients CSV",
                [
                    "company",
                    "contact",
                    "email",
                    "service",
                    "startdate",
                    "stage"
                ],
                MAX_CLIENT_ROWS
            );

            const tasks = await readCSV(
                taskFile,
                "Tasks CSV",
                [
                    "clientemail",
                    "title",
                    "owner",
                    "duedate",
                    "priority",
                    "status"
                ],
                MAX_TASK_ROWS
            );

            const plan = makePlan(
                existingData(),
                clients,
                tasks
            );

            pending = plan;

            info(
                `Ready to append ${plan.plannedClients.length} ` +
                `client(s) and ${plan.plannedTasks.length} task(s).\n` +
                `Skipped duplicates: ${plan.duplicateClients} ` +
                `clients, ${plan.duplicateTasks} tasks.\n` +
                "Existing records will not be replaced. " +
                "Export a JSON backup first."
            );

            $("bulk-import-apply").disabled =
                plan.plannedClients.length +
                plan.plannedTasks.length === 0;

        } catch (error) {
            info(
                "Preview failed: " + error.message,
                true
            );

        } finally {
            $("bulk-import-preview-button").disabled = false;
        }
    }

    function appendRecords() {
        if (!pending) return;

        let current;

        try {
            current = existingData();

        } catch (error) {
            info(
                "Import stopped: " + error.message,
                true
            );

            return;
        }

        if (
            current.rawClients !== pending.rawClients ||
            current.rawTasks !== pending.rawTasks
        ) {
            resetPreview();

            info(
                "Browser records changed after preview. " +
                "Please preview again.",
                true
            );

            return;
        }

        const confirmed = window.confirm(
            `Append ${pending.plannedClients.length} new client(s) ` +
            `and ${pending.plannedTasks.length} new task(s)? ` +
            "Existing records will stay."
        );

        if (!confirmed) return;

        const newClients = [
            ...current.clients,
            ...pending.plannedClients
        ];

        const newTasks = [
            ...current.tasks,
            ...pending.plannedTasks
        ];

        try {
            localStorage.setItem(
                CLIENTS_KEY,
                JSON.stringify(newClients)
            );

            localStorage.setItem(
                TASKS_KEY,
                JSON.stringify(newTasks)
            );

        } catch (error) {
            try {
                if (current.rawClients === null) {
                    localStorage.removeItem(CLIENTS_KEY);
                } else {
                    localStorage.setItem(
                        CLIENTS_KEY,
                        current.rawClients
                    );
                }

                if (current.rawTasks === null) {
                    localStorage.removeItem(TASKS_KEY);
                } else {
                    localStorage.setItem(
                        TASKS_KEY,
                        current.rawTasks
                    );
                }

                info(
                    "Import failed. Original records restored. " +
                    error.message,
                    true
                );

            } catch (restoreError) {
                info(
                    "Import failed and restoration was incomplete. " +
                    "Restore your JSON backup.",
                    true
                );
            }

            return;
        }

        const summary =
            `Bulk import completed: ${pending.plannedClients.length} ` +
            `clients and ${pending.plannedTasks.length} tasks added.`;

        try {
            sessionStorage.setItem(
                RESULT_KEY,
                summary
            );
        } catch (error) {
            // Session storage is optional.
        }

        window.location.reload();
    }

    function todayLocal() {
        const date = new Date();

        return date.getFullYear() + "-" +
            String(date.getMonth() + 1).padStart(2, "0") + "-" +
            String(date.getDate()).padStart(2, "0");
    }

    function downloadTemplate(kind) {
        const date = todayLocal();

        const csv = kind === "clients"
            ? (
                "company,contact,email,service,startDate,stage\r\n" +
                `Demo Alpha Studio,Alex Example,demo.alpha@example.com,Website Development,${date},Intake\r\n` +
                `Demo Beta Agency,Bailey Example,demo.beta@example.com,SEO,${date},Kickoff\r\n`
            )
            : (
                "clientEmail,title,owner,dueDate,priority,status,description\r\n" +
                `demo.alpha@example.com,Collect project requirements,Project Manager,${date},High,Not Started,Initial discovery\r\n` +
                `demo.beta@example.com,Schedule kickoff meeting,Account Manager,${date},Medium,In Progress,Confirm meeting date\r\n`
            );

        const blob = new Blob(
            ["\uFEFF" + csv],
            {type: "text/csv;charset=utf-8"}
        );

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;

        link.download = kind === "clients"
            ? "clientflow-clients-template.csv"
            : "clientflow-tasks-template.csv";

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    $("bulk-clients-file").addEventListener(
        "change",
        resetPreview
    );

    $("bulk-tasks-file").addEventListener(
        "change",
        resetPreview
    );

    $("bulk-import-preview-button").addEventListener(
        "click",
        previewImport
    );

    $("bulk-import-apply").addEventListener(
        "click",
        appendRecords
    );

    $("bulk-download-clients").addEventListener(
        "click",
        () => downloadTemplate("clients")
    );

    $("bulk-download-tasks").addEventListener(
        "click",
        () => downloadTemplate("tasks")
    );

    resetPreview();

    try {
        const lastResult = sessionStorage.getItem(RESULT_KEY);

        if (lastResult) {
            sessionStorage.removeItem(RESULT_KEY);

            info(lastResult);

            document.querySelector(
                '[data-tab="reports"]'
            ).click();
        }

    } catch (error) {
        // Some file:// browser contexts restrict sessionStorage.
    }
});
