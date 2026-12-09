/* ============================================================
   Clínica Vida y Salud — aplicación de gestión clínica
   Firebase Auth + Firestore. Sin build, sin dependencias locales.
   ============================================================ */

const firebaseConfig = {
  apiKey: "AIzaSyD3O2GE7_NC0PcAytZI0ZdvqgSJeQX4GYc",
  authDomain: "clinica-vida-y-salud.firebaseapp.com",
  projectId: "clinica-vida-y-salud",
  storageBucket: "clinica-vida-y-salud.firebasestorage.app",
  messagingSenderId: "360246703466",
  appId: "1:360246703466:web:865e2ab9ce03f9a67fe113"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
const FV = firebase.firestore.FieldValue;

/* Pago manual de Premium. El enlace es público y se puede cambiar aquí. */
const PREMIUM_PAYMENT_URL = "https://paypal.me/pintaconmigo227/2USD";
const PREMIUM_PRICE_LABEL = "2 USD";
const PREMIUM_DAYS = 30;
const TRIAL_DAYS = 15;

/* Cuentas de demostración públicas. Solo sirven para probar la app. */
const DEMO_ACCOUNTS = [
  { role: "Doctor", email: "doctor@clinicavidaysalud.com", password: "password123" },
  { role: "Recepción", email: "receptionist@clinicavidaysalud.com", password: "password123" }
];

/* ============ Estado ============ */
const state = {
  user: null,
  route: "dashboard",
  patients: [],
  tokens: [],
  prescriptions: [],
  bills: [],
  appointments: [],
  users: [],
  logs: [],
  paymentRequests: [],
  myPaymentRequest: null,
  pendingPatientId: null
};

const appEl = document.getElementById("app");
const modalRoot = document.getElementById("modal-root");
const toastRoot = document.getElementById("toast-root");

/* ============ Utilidades ============ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1] ? parts[1][0] : "")).toUpperCase();
}

function firstName(name) {
  return String(name || "").trim().split(/\s+/)[0] || "equipo";
}

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function localDateKey(value = new Date()) {
  const d = value instanceof Date ? value : toDate(value);
  if (!d) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isToday(value) {
  return localDateKey(value) === localDateKey(new Date());
}

function fmtDate(value) {
  const d = toDate(value);
  if (!d) return "—";
  return d.toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtDateTime(value) {
  const d = toDate(value);
  if (!d) return "—";
  return d.toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" }) +
    " · " + d.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
}

function fmtTime(value) {
  const d = toDate(value);
  if (!d) return "—";
  return d.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
}

function money(value) {
  const n = Number(value) || 0;
  return "$" + n.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function relativeTime(value) {
  const d = toDate(value);
  if (!d) return "";
  const diff = Date.now() - d.getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const days = Math.floor(h / 24);
  if (days < 30) return `hace ${days} d`;
  return fmtDate(d);
}

function roleLabel(role) {
  return role === "doctor" ? "Doctor" : role === "receptionist" ? "Recepción" : role === "admin" ? "Administración" : "Sin rol";
}

function isDoctor() { return state.user?.role === "doctor"; }
function isReceptionist() { return state.user?.role === "receptionist"; }
function isAdmin() { return state.user?.admin === true; }

const PLAN_LABELS = { trial: "Prueba gratis", premium: "Premium" };

function accountState(u = state.user) {
  if (!u) return { active: false, blocked: true, label: "Sin cuenta", detail: "" };
  if (u.admin) return { active: true, blocked: false, label: "Administración", detail: "Acceso completo" };
  if (u.blocked) return { active: false, blocked: true, label: "Bloqueada", detail: "Cuenta bloqueada por administración" };
  const now = Date.now();
  if (u.plan === "premium" && u.premiumUntil && toDate(u.premiumUntil)?.getTime() > now) {
    return { active: true, blocked: false, label: "Premium", detail: `Activo hasta ${fmtDate(u.premiumUntil)}` };
  }
  if (u.trialEndsAt && toDate(u.trialEndsAt)?.getTime() > now) {
    return { active: true, blocked: false, label: "Prueba gratis", detail: `Termina el ${fmtDate(u.trialEndsAt)}` };
  }
  return { active: false, blocked: true, label: "Vencida", detail: "Tu prueba de 15 días terminó" };
}

function daysLeft(value) {
  const d = toDate(value);
  if (!d) return 0;
  return Math.max(0, Math.ceil((d.getTime() - Date.now()) / 86400000));
}

const TOKEN_STATUS = { waiting: "En espera", "in-progress": "En consulta", completed: "Completado" };
const BILL_STATUS = { pending: "Pendiente", paid: "Pagada" };
const APPT_STATUS = { scheduled: "Programada", confirmed: "Confirmada", completed: "Completada", cancelled: "Cancelada" };
const GENDER = { male: "Masculino", female: "Femenino", other: "Otro" };

const ACTION_LABELS = {
  login: "Inicio de sesión",
  logout: "Cierre de sesión",
  user_registration: "Cuenta de recepción creada",
  patient_registration: "Paciente registrado",
  patient_update: "Paciente actualizado",
  token_generation: "Ficha generada",
  token_status: "Ficha actualizada",
  prescription_created: "Receta creada",
  bill_created: "Factura creada",
  bill_paid: "Factura pagada",
  appointment_created: "Cita agendada",
  appointment_status: "Cita actualizada",
  plan_update: "Plan actualizado",
  payment_dismissed: "Aviso de pago descartado"
};

function errorMessage(err) {
  const code = err?.code || "";
  const map = {
    "auth/invalid-credential": "Correo o contraseña incorrectos.",
    "auth/invalid-email": "El correo no es válido.",
    "auth/user-not-found": "No existe una cuenta con ese correo.",
    "auth/wrong-password": "La contraseña es incorrecta.",
    "auth/email-already-in-use": "Ese correo ya tiene una cuenta.",
    "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
    "auth/too-many-requests": "Demasiados intentos. Espera un momento e inténtalo de nuevo.",
    "auth/network-request-failed": "No hay conexión. Revisa tu internet.",
    "permission-denied": "No tienes permisos para esta acción.",
    "unavailable": "No se pudo conectar con el servidor. Inténtalo de nuevo.",
    "not-found": "El registro ya no existe."
  };
  return map[code] || err?.message || "Ocurrió un error inesperado.";
}

/* ============ Iconos ============ */
const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M8 7h8"/><path d="M8 11h8"/><path d="M8 15h5"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  lock: '<rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
  activity: '<path d="M3 12h4l2-7 4 14 2-7h6"/>',
  money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01"/><path d="M18 12h.01"/>',
  play: '<path d="m6 4 14 8-14 8Z"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  xCircle: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6"/><path d="m15 9-6 6"/>'
};

function icon(name, cls = "") {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
}

/* ============ Toast y modal ============ */
function toast(message, type = "ok") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

function openModal({ title, body, footer = "", narrow = false }) {
  modalRoot.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal ${narrow ? "narrow" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal-head">
          <h3>${esc(title)}</h3>
          <button class="icon-btn" type="button" data-close aria-label="Cerrar">${icon("x")}</button>
        </div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ""}
      </div>
    </div>`;
  $(".modal-backdrop", modalRoot).addEventListener("click", (e) => {
    if (e.target.classList.contains("modal-backdrop")) closeModal();
  });
  $$("[data-close]", modalRoot).forEach((btn) => btn.addEventListener("click", closeModal));
  const first = $("input, select, textarea", modalRoot);
  if (first) setTimeout(() => first.focus(), 30);
}

function closeModal() {
  modalRoot.innerHTML = "";
}

function submitForm(form, handler) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type="submit"]') ||
      document.querySelector(`button[form="${form.id}"]`);
    const original = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Guardando…"; }
    try {
      await handler();
    } catch (err) {
      console.error(err);
      toast(errorMessage(err), "error");
    } finally {
      if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = original; }
    }
  });
}

/* ============ Auditoría ============ */
async function log(action, details) {
  if (!state.user) return;
  try {
    await db.collection("auditLogs").add({
      userId: state.user.uid,
      userName: state.user.name || state.user.email,
      action,
      details: details || "",
      timestamp: FV.serverTimestamp()
    });
  } catch (err) {
    console.warn("No se pudo registrar la auditoría:", err);
  }
}

/* ============ Autenticación ============ */
function authBrand() {
  return `
    <section class="auth-brand">
      <div class="brand-lockup">
        <div class="brand-mark">+</div>
        <div><strong>Clínica Vida y Salud</strong><span>Gestión clínica</span></div>
      </div>
      <div class="auth-hero">
        <h1>Todo tu consultorio, en un solo lugar.</h1>
        <p>Pacientes, fichas, recetas, facturación y citas. Una herramienta clara para que el equipo atienda mejor y pierda menos tiempo en papeleo.</p>
        <div class="auth-points">
          <div>${icon("users")} Registro de pacientes con historial</div>
          <div>${icon("ticket")} Cola de fichas del día</div>
          <div>${icon("file")} Recetas y seguimiento</div>
          <div>${icon("shield")} Acceso por rol: doctor y recepción</div>
        </div>
      </div>
      <div class="auth-foot">Clínica Vida y Salud · Nariño, Colombia</div>
    </section>`;
}

async function openForgotPassword(suggestedEmail = "") {
  openModal({
    title: "Recuperar contraseña",
    narrow: true,
    body: `<form id="forgot-form" class="form-grid">
      <div class="field full">
        <label for="forgot-email">Correo de tu cuenta</label>
        <input class="input" id="forgot-email" name="email" type="email" required value="${esc(suggestedEmail)}" placeholder="correo@ejemplo.com">
        <span class="hint">Te enviaremos un enlace para crear una contraseña nueva.</span>
      </div>
    </form>`,
    footer: `<button class="btn ghost" data-close>Cancelar</button>
      <button class="btn primary" type="submit" form="forgot-form">Enviar enlace</button>`
  });
  const form = $("#forgot-form");
  submitForm(form, async () => {
    const email = String(new FormData(form).get("email") || "").trim();
    if (!email) throw new Error("Escribe tu correo.");
    await auth.sendPasswordResetEmail(email);
    closeModal();
    toast("Si el correo está registrado, recibirás un enlace para cambiar la contraseña.");
  });
}

/* ============ Bienvenida ============ */
async function demoLogin(btn) {
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Entrando…";
  try {
    await auth.signInWithEmailAndPassword(btn.dataset.demoEmail, btn.dataset.demoPass);
  } catch (err) {
    toast(errorMessage(err), "error");
    btn.disabled = false;
    btn.textContent = original;
  }
}

function renderWelcome() {
  const year = new Date().getFullYear();
  const demoRows = DEMO_ACCOUNTS.map((a) => `
    <div class="w-demo-row">
      <div class="w-demo-role">${esc(a.role)}</div>
      <div class="w-demo-data">
        <span>Correo</span><code>${esc(a.email)}</code>
        <span>Contraseña</span><code>${esc(a.password)}</code>
      </div>
      <button class="btn soft small" type="button" data-demo-email="${esc(a.email)}" data-demo-pass="${esc(a.password)}">Entrar como ${esc(a.role.toLowerCase())}</button>
    </div>`).join("");

  appEl.innerHTML = `
    <div class="welcome">
      <header class="w-nav">
        <div class="w-wrap w-nav-inner">
          <div class="brand-lockup">
            <div class="brand-mark">+</div>
            <div><strong>Clínica Vida y Salud</strong><span>Gestión clínica</span></div>
          </div>
          <div class="w-nav-actions">
            <button class="btn ghost small" type="button" data-to-login>Iniciar sesión</button>
            <button class="btn primary small" type="button" data-to-signup>Empezar gratis</button>
          </div>
        </div>
      </header>

      <main>
        <section class="w-wrap w-hero">
          <div class="w-hero-copy">
            <span class="w-eyebrow">${icon("activity")} Software para clínicas pequeñas</span>
            <h1>Tu clínica ordenada, tu equipo sin papeleo.</h1>
            <p>Pacientes, fichas, recetas, facturación y citas en una sola aplicación. Sin instalar nada y sin cuentas complicadas: entra y atiende.</p>
            <div class="w-cta">
              <button class="btn primary" type="button" data-to-signup>Crear cuenta gratis</button>
              <button class="btn ghost" type="button" data-to-login>Ya tengo cuenta</button>
            </div>
            <ul class="w-points">
              <li>${icon("check")} ${TRIAL_DAYS} días de prueba gratis, sin tarjeta</li>
              <li>${icon("check")} Acceso separado para doctor y recepción</li>
              <li>${icon("check")} Funciona en computador, tableta y celular</li>
            </ul>
          </div>

          <div class="w-preview" aria-hidden="true">
            <div class="w-preview-top">
              <span class="dot"></span><span class="dot"></span><span class="dot"></span>
              <span class="w-preview-url">Panel de la clínica</span>
            </div>
            <div class="w-preview-body">
              <div class="w-preview-head">
                <div><strong>Hola, Dra. Demo</strong><span>Resumen de hoy</span></div>
                <span class="w-pill">Premium</span>
              </div>
              <div class="w-mini-stats">
                <div><span>Pacientes</span><strong>128</strong></div>
                <div><span>Fichas hoy</span><strong>14</strong></div>
                <div><span>Por cobrar</span><strong>$ 86.000</strong></div>
              </div>
              <div class="w-mini-list">
                <div><span class="w-avatar">JP</span><div><strong>Juan Pérez</strong><span>En consulta</span></div><span class="w-tag">Ficha 14</span></div>
                <div><span class="w-avatar">MG</span><div><strong>María Gómez</strong><span>En espera</span></div><span class="w-tag">Ficha 15</span></div>
                <div><span class="w-avatar">LC</span><div><strong>Luis Castro</strong><span>Receta lista</span></div><span class="w-tag">Ficha 16</span></div>
              </div>
            </div>
          </div>
        </section>

        <section class="w-wrap w-section">
          <div class="w-section-head">
            <span class="w-eyebrow">Todo lo esencial</span>
            <h2>Menos planillas, más tiempo con tus pacientes</h2>
            <p>Las tareas del día a día de un consultorio, resueltas en una sola pantalla.</p>
          </div>
          <div class="w-features">
            <article class="w-feature">
              <span class="w-feature-icon tone-teal">${icon("users")}</span>
              <h3>Pacientes e historial</h3>
              <p>Registra datos, alergias y antecedentes. Encuentra a cualquier paciente en segundos.</p>
            </article>
            <article class="w-feature">
              <span class="w-feature-icon tone-amber">${icon("ticket")}</span>
              <h3>Fichas y cola del día</h3>
              <p>Genera fichas, controla quién espera y marca el paso a consulta sin gritar nombres.</p>
            </article>
            <article class="w-feature">
              <span class="w-feature-icon tone-blue">${icon("file")}</span>
              <h3>Recetas claras</h3>
              <p>Deja por escrito medicamentos, dosis e indicaciones asociados a cada paciente.</p>
            </article>
            <article class="w-feature">
              <span class="w-feature-icon tone-rose">${icon("receipt")}</span>
              <h3>Facturación al día</h3>
              <p>Cobra, marca facturas pagadas y revisa los ingresos del día sin hojas de cálculo.</p>
            </article>
            <article class="w-feature">
              <span class="w-feature-icon tone-teal">${icon("calendar")}</span>
              <h3>Citas y agenda</h3>
              <p>Agenda, confirma y cierra citas. Todo el equipo ve el mismo calendario.</p>
            </article>
            <article class="w-feature">
              <span class="w-feature-icon tone-amber">${icon("shield")}</span>
              <h3>Roles y permisos</h3>
              <p>Recepción gestiona pacientes y pagos; el doctor crea recetas. Cada quien ve lo que necesita.</p>
            </article>
          </div>
        </section>

        <section class="w-wrap w-section">
          <div class="w-section-head">
            <span class="w-eyebrow">Precio simple</span>
            <h2>Empieza gratis y decide después</h2>
          </div>
          <div class="w-plans">
            <article class="w-plan-card">
              <span class="w-plan-tag">Para probar</span>
              <h3>Prueba gratis</h3>
              <div class="w-price">$0 <span>/ ${TRIAL_DAYS} días</span></div>
              <ul class="w-points">
                <li>${icon("check")} Acceso completo a todas las secciones</li>
                <li>${icon("check")} Sin tarjeta de crédito</li>
                <li>${icon("check")} Crea tu cuenta de recepción en un minuto</li>
              </ul>
              <button class="btn primary block" type="button" data-to-signup>Crear cuenta gratis</button>
            </article>
            <article class="w-plan-card featured">
              <span class="w-plan-tag">Cuando la prueba termine</span>
              <h3>Premium</h3>
              <div class="w-price">${PREMIUM_PRICE_LABEL} <span>/ ${PREMIUM_DAYS} días</span></div>
              <ul class="w-points">
                <li>${icon("check")} Todo lo de la prueba, sin límite de tiempo</li>
                <li>${icon("check")} Pago manual por PayPal, sin suscripciones</li>
                <li>${icon("check")} Un administrador confirma tu pago y activa el acceso</li>
              </ul>
              <button class="btn ghost block" type="button" data-to-login>Ya soy cliente</button>
            </article>
          </div>
        </section>

        <section class="w-wrap w-section" id="demo">
          <div class="w-demo">
            <div class="w-demo-head">
              <span class="w-eyebrow light">${icon("play")} Prueba sin registrarte</span>
              <h2>Cuentas de demostración</h2>
              <p>Estas cuentas son públicas y sirven solo para conocer la app. Entra con un clic o usa el correo y la contraseña que aparecen aquí abajo.</p>
            </div>
            <div class="w-demo-list">${demoRows}</div>
            <p class="w-demo-note">No escribas información real de pacientes en las cuentas de demostración.</p>
          </div>
        </section>
      </main>

      <footer class="w-footer">
        <div class="w-wrap w-footer-inner">
          <div class="brand-lockup">
            <div class="brand-mark">+</div>
            <div><strong>Clínica Vida y Salud</strong><span>Gestión clínica</span></div>
          </div>
          <p>Clínica Vida y Salud · Nariño, Colombia · Versión de demostración</p>
          <p>© ${year} · Hecho para consultorios que quieren trabajar tranquilos.</p>
        </div>
      </footer>
    </div>`;

  $$("[data-to-login]", appEl).forEach((b) => b.addEventListener("click", () => renderAuth("login")));
  $$("[data-to-signup]", appEl).forEach((b) => b.addEventListener("click", () => renderAuth("signup")));
  $$("[data-demo-email]", appEl).forEach((b) => b.addEventListener("click", () => demoLogin(b)));
}

function renderAuth(mode = "login", message = "") {
  const isLogin = mode === "login";
  appEl.innerHTML = `
    <div class="auth">
      ${authBrand()}
      <section class="auth-panel">
        <div class="auth-card">
          <h2>${isLogin ? "Bienvenido" : "Crear cuenta"}</h2>
          <p class="sub">${isLogin
            ? "Inicia sesión para entrar al panel de la clínica."
            : "Crea una cuenta de recepción. Los doctores se asignan desde administración."}</p>
          ${message ? `<div class="auth-error">${esc(message)}</div>` : ""}
          <form class="auth-form" id="auth-form">
            ${isLogin ? "" : `
              <div class="field">
                <label for="name">Nombre completo</label>
                <input class="input" id="name" name="name" autocomplete="name" required placeholder="Tu nombre">
              </div>`}
            <div class="field">
              <label for="email">Correo electrónico</label>
              <input class="input" id="email" name="email" type="email" autocomplete="email" required placeholder="correo@ejemplo.com">
            </div>
            <div class="field">
              <label for="password">Contraseña</label>
              <input class="input" id="password" name="password" type="password" autocomplete="${isLogin ? "current-password" : "new-password"}" required minlength="6" placeholder="Mínimo 6 caracteres">
              ${isLogin ? `<button type="button" class="link-btn" id="forgot-pass">¿Olvidaste tu contraseña?</button>` : ""}
            </div>
            ${isLogin ? "" : `
              <div class="field">
                <label for="confirm">Confirmar contraseña</label>
                <input class="input" id="confirm" name="confirm" type="password" autocomplete="new-password" required minlength="6" placeholder="Repite la contraseña">
              </div>`}
            <button class="btn primary block" type="submit">${isLogin ? "Iniciar sesión" : "Crear cuenta"}</button>
          </form>
          <div class="auth-switch">
            ${isLogin
              ? '¿No tienes cuenta? <button type="button" id="to-signup">Crea una aquí</button>'
              : '¿Ya tienes cuenta? <button type="button" id="to-login">Inicia sesión</button>'}
          </div>
          ${isLogin ? `
            <div class="demo-box">
              <strong>Cuentas de prueba (públicas)</strong><br>
              Doctor: <code>doctor@clinicavidaysalud.com</code> / <code>password123</code><br>
              Recepción: <code>receptionist@clinicavidaysalud.com</code> / <code>password123</code>
            </div>` : ""}
          <div class="auth-switch" style="margin-top:14px">
            <button type="button" id="to-welcome">← Volver a la página de inicio</button>
          </div>
        </div>
      </section>
    </div>`;

  $("#to-signup")?.addEventListener("click", () => renderAuth("signup"));
  $("#to-login")?.addEventListener("click", () => renderAuth("login"));
  $("#to-welcome")?.addEventListener("click", renderWelcome);
  $("#forgot-pass")?.addEventListener("click", () => openForgotPassword($("#email").value.trim()));

  $("#auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = isLogin ? "Entrando…" : "Creando cuenta…";
    try {
      const fd = new FormData(form);
      const email = String(fd.get("email") || "").trim();
      const password = String(fd.get("password") || "");
      if (isLogin) {
        await auth.signInWithEmailAndPassword(email, password);
      } else {
        const name = String(fd.get("name") || "").trim();
        const confirm = String(fd.get("confirm") || "");
        if (name.length < 2) throw new Error("Escribe tu nombre completo.");
        if (password.length < 6) throw new Error("La contraseña debe tener al menos 6 caracteres.");
        if (password !== confirm) throw new Error("Las contraseñas no coinciden.");
        const cred = await auth.createUserWithEmailAndPassword(email, password);
        try {
          await db.collection("users").doc(cred.user.uid).set({
            name,
            email,
            role: "receptionist",
            plan: "trial",
            blocked: false,
            trialEndsAt: new Date(Date.now() + 15 * 86400000),
            createdAt: FV.serverTimestamp()
          });
          await db.collection("auditLogs").add({
            userId: cred.user.uid,
            userName: name,
            action: "user_registration",
            details: `Cuenta de recepción creada: ${email}`,
            timestamp: FV.serverTimestamp()
          });
        } catch (profileErr) {
          await cred.user.delete().catch(() => {});
          throw profileErr;
        }
      }
    } catch (err) {
      console.error(err);
      renderAuth(mode, errorMessage(err));
    } finally {
      if (btn.isConnected) { btn.disabled = false; btn.textContent = original; }
    }
  });
}

/* ============ Pago manual y avisos ============ */
async function fetchMyPaymentRequest(uid) {
  try {
    const snap = await db.collection("paymentRequests").doc(uid).get();
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  } catch (err) {
    console.warn("No se pudo leer el aviso de pago:", err);
    return null;
  }
}

async function sendPaymentNotice(note) {
  const u = state.user;
  const ref = db.collection("paymentRequests").doc(u.uid);
  const existing = await ref.get();
  const data = {
    uid: u.uid,
    email: u.email,
    name: u.name || u.email,
    note: String(note || "").trim(),
    status: "pending",
    updatedAt: FV.serverTimestamp()
  };
  if (!existing.exists) data.createdAt = FV.serverTimestamp();
  await ref.set(data, { merge: true });
  const fresh = await ref.get();
  state.myPaymentRequest = fresh.exists
    ? { id: fresh.id, ...fresh.data() }
    : { id: u.uid, ...data };
  return state.myPaymentRequest;
}

function openPaymentNotice(onDone) {
  const u = state.user;
  const req = state.myPaymentRequest;
  const sent = req?.status === "pending";
  openModal({
    title: sent ? "Aviso de pago enviado" : "Avisar que ya pagué",
    body: `
      <div class="pay-steps">
        <div><span>1</span><p>Paga <strong>${PREMIUM_PRICE_LABEL}</strong> desde el enlace de PayPal.</p></div>
        <div><span>2</span><p>En la nota del pago escribe el correo de tu cuenta: <strong>${esc(u.email)}</strong>.</p></div>
        <div><span>3</span><p>Envía este aviso. Un administrador verificará el pago y activará <strong>${PREMIUM_DAYS} días</strong> de premium.</p></div>
      </div>
      ${sent ? `<div class="notice ok">${icon("checkCircle")}<div><strong>Aviso enviado</strong><br>El ${esc(fmtDateTime(req.updatedAt || req.createdAt))} avisaste que pagaste. Está pendiente de revisión.</div></div>` : ""}
      <form id="pay-notice-form" class="form-grid">
        <div class="field full">
          <label for="pay-note">Nota para el administrador (opcional)</label>
          <textarea class="textarea" id="pay-note" name="note" placeholder="Ej.: pagué desde la cuenta de un familiar el 8 de diciembre.">${esc(req?.note || "")}</textarea>
          <span class="hint">El aviso no activa el premium por sí solo: el administrador debe confirmar el pago.</span>
        </div>
      </form>`,
    footer: `<a class="btn ghost" href="${PREMIUM_PAYMENT_URL}" target="_blank" rel="noopener">${icon("money")} Ir a PayPal</a>
      <button class="btn primary" type="submit" form="pay-notice-form">${sent ? "Actualizar aviso" : "Enviar aviso"}</button>`
  });
  const form = $("#pay-notice-form");
  submitForm(form, async () => {
    const note = new FormData(form).get("note");
    await sendPaymentNotice(note);
    closeModal();
    toast("Listo. Un administrador revisará tu pago.");
    if (onDone) await onDone();
  });
}

function renderPaywall(acc, request = state.myPaymentRequest) {
  const u = state.user;
  const expired = acc.label === "Vencida";
  const pending = request?.status === "pending";
  appEl.innerHTML = `
    <div class="auth">
      ${authBrand()}
      <section class="auth-panel">
        <div class="auth-card">
          <h2>${expired ? "Tu prueba terminó" : "Cuenta bloqueada"}</h2>
          <p class="sub">${expired
            ? "La prueba gratis de 15 días venció. Para seguir usando la clínica necesitas un plan premium."
            : "Un administrador bloqueó esta cuenta. Escríbele para revisar tu caso."}</p>
          <div class="plan-box">
            <div><span>Cuenta</span><strong>${esc(u.email || "")}</strong></div>
            <div><span>Estado</span><strong>${esc(acc.label)}</strong></div>
            <div><span>Detalle</span><strong>${esc(acc.detail)}</strong></div>
          </div>
          ${pending ? `<div class="notice ok">${icon("checkCircle")}<div><strong>Aviso de pago pendiente</strong><br>Recibido el ${esc(fmtDateTime(request.updatedAt || request.createdAt))} — el administrador lo revisará pronto.</div></div>` : ""}
          <p class="sub" style="margin-top:16px">${expired
            ? `Paga ${PREMIUM_PRICE_LABEL} con PayPal y escribe el correo de tu cuenta en la nota. Después pulsa «Ya pagué» para avisar al administrador; al confirmarlo, activará ${PREMIUM_DAYS} días de premium.`
            : "Pide a un administrador que revise tu cuenta. Cuando la reactive, vuelve a iniciar sesión."}</p>
          <div class="row-actions" style="margin-top:18px">
            ${expired ? `<a class="btn primary" href="${PREMIUM_PAYMENT_URL}" target="_blank" rel="noopener">Pagar premium (${PREMIUM_PRICE_LABEL})</a>
            <button class="btn soft" id="pay-notice">${icon("checkCircle")} ${pending ? "Ya pagué · ver aviso" : "Ya pagué"}</button>` : ""}
            <button class="btn ${expired ? "ghost" : "primary"}" id="pay-logout">Cerrar sesión</button>
            <button class="btn ghost" id="pay-reset">Cambiar contraseña</button>
          </div>
        </div>
      </section>
    </div>`;
  $("#pay-logout").addEventListener("click", () => auth.signOut());
  $("#pay-notice")?.addEventListener("click", () => openPaymentNotice(async () => {
    renderPaywall(acc, state.myPaymentRequest);
  }));
  $("#pay-reset").addEventListener("click", async () => {
    try {
      await auth.sendPasswordResetEmail(u.email);
      toast("Te enviamos un correo para cambiar la contraseña.");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  });
}

auth.onAuthStateChanged(async (fbUser) => {
  if (!fbUser) {
    state.user = null;
    state.myPaymentRequest = null;
    renderWelcome();
    return;
  }
  try {
    let snap = await db.collection("users").doc(fbUser.uid).get();
    // Al registrarse, el evento de auth puede llegar antes de que se guarde el perfil.
    for (let attempt = 0; attempt < 4 && !snap.exists; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      snap = await db.collection("users").doc(fbUser.uid).get();
    }
    if (auth.currentUser?.uid !== fbUser.uid) return;
    if (!snap.exists) {
      await auth.signOut();
      renderAuth("login", "Tu cuenta no tiene perfil asignado. Pide al administrador que te asigne un rol.");
      return;
    }
    const data = snap.data();
    state.user = {
      uid: fbUser.uid,
      email: fbUser.email,
      name: data.name || fbUser.email,
      role: data.role || "receptionist",
      admin: data.admin === true,
      plan: data.plan || "trial",
      blocked: data.blocked === true,
      trialEndsAt: data.trialEndsAt || null,
      premiumUntil: data.premiumUntil || null,
      createdAt: data.createdAt
    };
    const acc = accountState();
    if (!acc.active) {
      state.myPaymentRequest = await fetchMyPaymentRequest(fbUser.uid);
      renderPaywall(acc, state.myPaymentRequest);
      return;
    }
    await renderApp();
  } catch (err) {
    console.error(err);
    renderAuth("login", "No se pudo cargar tu perfil. Revisa tu conexión e inténtalo de nuevo.");
  }
});

async function logout() {
  await log("logout", "Cierre de sesión");
  await auth.signOut();
}

/* ============ Carga de datos ============ */
function byDateDesc(field) {
  return (a, b) => {
    const da = toDate(a[field]);
    const db_ = toDate(b[field]);
    return (db_ ? db_.getTime() : 0) - (da ? da.getTime() : 0);
  };
}

async function loadAll() {
  const usersRequest = isAdmin() ? db.collection("users").limit(500).get() : Promise.resolve(null);
  const requestsRequest = isAdmin() ? db.collection("paymentRequests").limit(200).get() : Promise.resolve(null);
  const myRequest = db.collection("paymentRequests").doc(state.user.uid).get()
    .catch((err) => { console.warn("Aviso de pago:", err); return null; });
  const [patients, tokens, prescriptions, bills, appointments, logs, users, requests, mine] = await Promise.all([
    db.collection("patients").limit(500).get(),
    db.collection("tokens").limit(500).get(),
    db.collection("prescriptions").limit(500).get(),
    db.collection("bills").limit(500).get(),
    db.collection("appointments").limit(500).get(),
    db.collection("auditLogs").limit(60).get(),
    usersRequest,
    requestsRequest,
    myRequest
  ]);
  state.patients = patients.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byDateDesc("registeredAt"));
  state.tokens = tokens.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byDateDesc("issuedAt"));
  state.prescriptions = prescriptions.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byDateDesc("createdAt"));
  state.bills = bills.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byDateDesc("createdAt"));
  state.appointments = appointments.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => {
    const da = toDate(a.date)?.getTime() || 0;
    const db_ = toDate(b.date)?.getTime() || 0;
    return da - db_;
  });
  state.logs = logs.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byDateDesc("timestamp"));
  state.users = users ? users.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byDateDesc("createdAt")) : [];
  state.paymentRequests = requests
    ? requests.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byDateDesc("updatedAt"))
    : [];
  state.myPaymentRequest = mine && mine.exists
    ? { id: mine.id, ...mine.data() }
    : (isAdmin() ? state.paymentRequests.find((r) => r.id === state.user.uid) || null : null);
}

async function refresh() {
  await loadAll();
  renderRoute();
}

/* ============ Shell y navegación ============ */
const NAV = [
  { id: "dashboard", label: "Panel", icon: "grid" },
  { id: "patients", label: "Pacientes", icon: "users" },
  { id: "tokens", label: "Fichas", icon: "ticket" },
  { id: "prescriptions", label: "Recetas", icon: "file" },
  { id: "billing", label: "Facturación", icon: "receipt" },
  { id: "appointments", label: "Citas", icon: "calendar" },
  { id: "admin", label: "Administración", icon: "shield" },
  { id: "settings", label: "Ajustes", icon: "settings" }
];

const TITLES = {
  dashboard: ["Panel", "Resumen de tu clínica"],
  patients: ["Pacientes", "Registros e información de pacientes"],
  tokens: ["Fichas", "Cola de atención del día"],
  prescriptions: ["Recetas", "Recetas y medicamentos"],
  billing: ["Facturación", "Facturas y pagos"],
  appointments: ["Citas", "Agenda de la clínica"],
  admin: ["Administración", "Cuentas, planes y accesos"],
  settings: ["Ajustes", "Tu cuenta y configuración"]
};

async function renderApp() {
  const u = state.user;
  const pendingPayments = state.paymentRequests.filter((r) => r.status === "pending").length;
  appEl.innerHTML = `
    <div class="layout">
      <div class="nav-overlay" id="nav-overlay"></div>
      <aside class="sidebar" id="sidebar">
        <div class="brand-lockup">
          <div class="brand-mark">+</div>
          <div><strong>Clínica Vida y Salud</strong><span>Gestión clínica</span></div>
        </div>
        <nav class="nav" id="nav">
          ${NAV.filter((n) => n.id !== "admin" || isAdmin())
            .map((n) => `<a class="nav-link" href="#/${n.id}" data-nav="${n.id}">${icon(n.icon)}<span>${n.label}</span>${n.id === "admin" && pendingPayments ? `<span class="nav-badge">${pendingPayments}</span>` : ""}</a>`).join("")}
        </nav>
        <div class="sidebar-foot">
          <div class="user-mini">
            <span class="avatar">${esc(initials(u.name))}</span>
            <div style="min-width:0"><strong>${esc(u.name)}</strong><span>${u.admin ? "Administración" : roleLabel(u.role)}</span></div>
          </div>
          <button class="btn ghost small" id="logout-btn">${icon("logout")} Cerrar sesión</button>
        </div>
      </aside>
      <div class="content">
        <header class="topbar">
          <button class="icon-btn" id="menu-btn" aria-label="Abrir menú">${icon("menu")}</button>
          <div><h1 id="page-title">Panel</h1><p id="page-sub">Resumen de tu clínica</p></div>
          <div class="topbar-user">
            <span class="avatar">${esc(initials(u.name))}</span>
            <div><strong>${esc(u.name)}</strong><span>${u.admin ? "Administración" : roleLabel(u.role)}</span></div>
          </div>
        </header>
        <main id="main"><div class="loading">Cargando…</div></main>
      </div>
    </div>`;

  $("#logout-btn").addEventListener("click", logout);
  $("#menu-btn").addEventListener("click", () => document.body.classList.toggle("nav-open"));
  $("#nav-overlay").addEventListener("click", () => document.body.classList.remove("nav-open"));

  try {
    await loadAll();
    renderRoute();
  } catch (err) {
    console.error(err);
    $("#main").innerHTML = `<div class="empty">No se pudieron cargar los datos.<br>${esc(errorMessage(err))}</div>`;
  }
}

function currentRoute() {
  const hash = location.hash.replace(/^#\/?/, "");
  return TITLES[hash] ? hash : "dashboard";
}

function navigate(route) {
  if (currentRoute() === route) renderRoute();
  else location.hash = "#/" + route;
}

function updateNav(route) {
  $$("[data-nav]").forEach((el) => el.classList.toggle("active", el.dataset.nav === route));
  const t = TITLES[route] || TITLES.dashboard;
  const title = $("#page-title");
  const sub = $("#page-sub");
  if (title) title.textContent = t[0];
  if (sub) sub.textContent = t[1];
}

function renderRoute() {
  if (!state.user) return;
  let route = currentRoute();
  if (route === "admin" && !isAdmin()) route = "dashboard";
  state.route = route;
  updateNav(route);
  const main = $("#main");
  if (!main) return;
  const render = RENDERERS[route] || renderDashboard;
  try {
    render(main);
  } catch (err) {
    console.error(err);
    main.innerHTML = `<div class="empty">No se pudo mostrar esta sección.<br>${esc(errorMessage(err))}</div>`;
  }
  document.body.classList.remove("nav-open");
  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", () => {
  if (state.user) renderRoute();
});

/* ============ Panel ============ */
function todayLong() {
  return new Date().toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function statCard(label, value, iconName, tone, foot) {
  return `<article class="stat">
    <div class="stat-icon tone-${tone}">${icon(iconName)}</div>
    <div>
      <div class="label">${esc(label)}</div>
      <div class="value">${esc(value)}</div>
      <div class="foot">${esc(foot)}</div>
    </div>
  </article>`;
}

function activityItem(l) {
  const label = ACTION_LABELS[l.action] || l.action || "Movimiento";
  return `<li>
    <span class="dot"></span>
    <div>
      <strong>${esc(l.userName || "Sistema")}</strong> · ${esc(label)}
      <p>${esc(l.details || "")}</p>
    </div>
    <time>${esc(relativeTime(l.timestamp))}</time>
  </li>`;
}

function renderDashboard(main) {
  const todayTokens = state.tokens.filter((t) => isToday(t.issuedAt));
  const waiting = todayTokens.filter((t) => t.status === "waiting").length;
  const inProgress = todayTokens.filter((t) => t.status === "in-progress").length;
  const pendingBills = state.bills.filter((b) => b.status === "pending");
  const pendingTotal = pendingBills.reduce((s, b) => s + (Number(b.total) || 0), 0);
  const todayRevenue = state.bills
    .filter((b) => b.status === "paid" && isToday(b.paidAt))
    .reduce((s, b) => s + (Number(b.total) || 0), 0);
  const upcoming = state.appointments.filter((a) => {
    const d = toDate(a.date);
    return d && d.getTime() >= Date.now() && (a.status === "scheduled" || a.status === "confirmed");
  }).length;
  const recent = state.logs.slice(0, 6);
  const pendingPayments = isAdmin()
    ? state.paymentRequests.filter((r) => r.status === "pending")
    : [];

  main.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Hola, ${esc(firstName(state.user.name))}</h2>
        <p>${esc(todayLong())} · Esto es lo que está pasando en tu clínica.</p>
      </div>
      <div class="page-actions">
        ${isReceptionist() ? `<button class="btn primary" id="dash-patient">${icon("plus")} Registrar paciente</button>` : ""}
        <button class="btn ghost" id="dash-token">${icon("ticket")} Generar ficha</button>
      </div>
    </div>

    ${pendingPayments.length ? `
      <div class="notice warn">
        ${icon("money")}
        <div><strong>${pendingPayments.length} ${pendingPayments.length === 1 ? "aviso de pago" : "avisos de pago"} por revisar</strong><br>Verifica el pago en PayPal y activa el premium desde Administración.</div>
        <button class="btn soft small" data-go="admin">Revisar</button>
      </div>` : ""}

    <div class="stats">
      ${statCard("Pacientes", state.patients.length, "users", "teal", "Registrados en total")}
      ${statCard("Fichas de hoy", todayTokens.length, "ticket", "amber", `${waiting} en espera`)}
      ${statCard("En consulta", inProgress, "clock", "blue", "Atención en curso")}
      ${statCard("Facturas pendientes", pendingBills.length, "receipt", "rose", `${money(pendingTotal)} por cobrar`)}
    </div>

    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h3>Actividad reciente</h3><span class="muted">Últimos movimientos</span></div>
        ${recent.length
          ? `<ul class="activity">${recent.map(activityItem).join("")}</ul>`
          : `<div class="empty">Todavía no hay actividad registrada.</div>`}
      </section>
      <section class="card">
        <div class="card-head"><h3>Resumen de hoy</h3></div>
        <div class="summary">
          <div><span>Ingresos de hoy</span><strong>${money(todayRevenue)}</strong></div>
          <div><span>Recetas registradas</span><strong>${state.prescriptions.length}</strong></div>
          <div><span>Citas próximas</span><strong>${upcoming}</strong></div>
        </div>
      </section>
    </div>

    <section class="card">
      <div class="card-head"><h3>Acciones rápidas</h3></div>
      <div class="quick">
        ${isReceptionist() ? `<button data-new-patient>${icon("users")} Registrar paciente</button>` : ""}
        <button data-go="tokens">${icon("ticket")} Generar ficha</button>
        ${isDoctor() ? `<button data-go="prescriptions">${icon("file")} Nueva receta</button>` : ""}
        <button data-go="billing">${icon("receipt")} Ver facturación</button>
        <button data-go="appointments">${icon("calendar")} Ver citas</button>
      </div>
    </section>`;

  $("#dash-patient")?.addEventListener("click", () => openPatientForm());
  $("#dash-token")?.addEventListener("click", () => openTokenForm());
  $$("[data-go]", main).forEach((btn) => btn.addEventListener("click", () => navigate(btn.dataset.go)));
  $$("[data-new-patient]", main).forEach((btn) => btn.addEventListener("click", () => openPatientForm()));
}

/* ============ Pacientes ============ */
function patientRow(p) {
  const search = [p.name, p.phone, p.email].map((v) => String(v || "").toLowerCase()).join(" ");
  const allergies = Array.isArray(p.allergies)
    ? p.allergies
    : String(p.allergies || "").split(",").map((s) => s.trim()).filter(Boolean);
  return `<tr data-search="${esc(search)}">
    <td>
      <div class="cell-main">
        <span class="avatar">${esc(initials(p.name))}</span>
        <div><strong>${esc(p.name)}</strong><span>ID: ${esc(p.id.slice(0, 8))}</span></div>
      </div>
    </td>
    <td>
      <div>${esc(p.phone || "—")}</div>
      <div class="sub">${esc(p.email || "Sin correo")}</div>
    </td>
    <td>
      <div>${esc(p.age ?? "—")} años · ${esc(GENDER[p.gender] || p.gender || "—")}</div>
      <div class="sub">Sangre: ${esc(p.bloodGroup || "—")}${allergies.length ? " · Alergias: " + esc(allergies.join(", ")) : ""}</div>
    </td>
    <td>${esc(fmtDate(p.registeredAt))}</td>
    <td><button class="btn ghost small" data-view-patient="${esc(p.id)}">Ver</button></td>
  </tr>`;
}

function renderPatients(main) {
  const list = state.patients;
  main.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Pacientes</h2>
        <p>${list.length} ${list.length === 1 ? "paciente registrado" : "pacientes registrados"}</p>
      </div>
      <div class="page-actions">
        <div class="search">
          ${icon("search")}
          <input id="patient-search" placeholder="Buscar por nombre, teléfono o correo" autocomplete="off">
        </div>
        ${isReceptionist() ? `<button class="btn primary" id="add-patient">${icon("plus")} Registrar paciente</button>` : ""}
      </div>
    </div>
    <section class="card">
      ${list.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Paciente</th><th>Contacto</th><th>Detalles</th><th>Registrado</th><th></th></tr></thead>
            <tbody id="patients-body">
              ${list.map(patientRow).join("")}
              <tr id="patient-no-results" hidden><td colspan="5"><div class="empty">No hay pacientes que coincidan con la búsqueda.</div></td></tr>
            </tbody>
          </table>
        </div>` : `<div class="empty">Aún no hay pacientes registrados.<br>Usa “Registrar paciente” para crear el primero.</div>`}
    </section>`;

  $("#add-patient")?.addEventListener("click", () => openPatientForm());

  const search = $("#patient-search");
  if (search) {
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      let visible = 0;
      $$("#patients-body tr[data-search]").forEach((row) => {
        const show = !q || row.dataset.search.includes(q);
        row.hidden = !show;
        if (show) visible++;
      });
      const empty = $("#patient-no-results");
      if (empty) empty.hidden = visible > 0;
    });
  }

  $$("[data-view-patient]", main).forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = state.patients.find((x) => x.id === btn.dataset.viewPatient);
      if (p) openPatientDetail(p);
    });
  });
}

/* ============ Fichas ============ */
function badge(status, map) {
  return `<span class="badge ${esc(status)}">${esc(map[status] || status)}</span>`;
}

function renderTokens(main) {
  const list = state.tokens
    .filter((t) => isToday(t.issuedAt))
    .sort((a, b) => (Number(b.tokenNumber) || 0) - (Number(a.tokenNumber) || 0));
  const waiting = list.filter((t) => t.status === "waiting").length;
  const inProgress = list.filter((t) => t.status === "in-progress").length;
  const completed = list.filter((t) => t.status === "completed").length;

  main.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Fichas de hoy</h2>
        <p>${esc(todayLong())} · ${list.length} ${list.length === 1 ? "ficha emitida" : "fichas emitidas"}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" id="add-token">${icon("plus")} Generar ficha</button>
      </div>
    </div>

    <div class="stats">
      ${statCard("Total hoy", list.length, "ticket", "teal", "Fichas emitidas")}
      ${statCard("En espera", waiting, "clock", "amber", "Por atender")}
      ${statCard("En consulta", inProgress, "activity", "blue", "Ahora mismo")}
      ${statCard("Completadas", completed, "checkCircle", "teal", "Atendidas")}
    </div>

    <section class="card">
      ${list.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Ficha</th><th>Paciente</th><th>Estado</th><th>Prioridad</th><th>Emitida</th><th></th></tr></thead>
            <tbody>
              ${list.map((t) => `
                <tr>
                  <td><strong>#${esc(t.tokenNumber ?? "—")}</strong></td>
                  <td><div class="cell-main"><span class="avatar">${esc(initials(t.patientName))}</span><div><strong>${esc(t.patientName || "—")}</strong><span>${esc(t.patientId ? "ID: " + t.patientId.slice(0, 8) : "")}</span></div></div></td>
                  <td>${badge(t.status, TOKEN_STATUS)}</td>
                  <td>${badge(t.priority || "normal", { normal: "Normal", urgent: "Urgente" })}</td>
                  <td>${esc(fmtTime(t.issuedAt))}</td>
                  <td>
                    <div class="row-actions">
                      ${t.status === "waiting" ? `<button class="btn soft small" data-token-start="${esc(t.id)}">${icon("play")} Iniciar</button>` : ""}
                      ${t.status === "in-progress" ? `<button class="btn primary small" data-token-complete="${esc(t.id)}">${icon("check")} Completar</button>` : ""}
                      ${t.status === "completed" ? `<span class="sub">Atendida</span>` : ""}
                    </div>
                  </td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>` : `<div class="empty">No se han generado fichas hoy.<br>Usa “Generar ficha” para iniciar la cola.</div>`}
    </section>`;

  $("#add-token").addEventListener("click", () => openTokenForm());
  $$("[data-token-start]", main).forEach((btn) =>
    btn.addEventListener("click", () => updateTokenStatus(btn.dataset.tokenStart, "in-progress")));
  $$("[data-token-complete]", main).forEach((btn) =>
    btn.addEventListener("click", () => updateTokenStatus(btn.dataset.tokenComplete, "completed")));

  if (state.pendingPatientId) {
    const id = state.pendingPatientId;
    state.pendingPatientId = null;
    setTimeout(() => openTokenForm(id), 30);
  }
}

async function generateToken(patientId, priority) {
  const patient = state.patients.find((p) => p.id === patientId);
  if (!patient) throw new Error("Selecciona un paciente.");
  const day = localDateKey(new Date());
  const counterRef = db.collection("counters").doc(`tokens-${day}`);
  let number = 1;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(counterRef);
    number = snap.exists ? (Number(snap.data().count) || 0) + 1 : 1;
    tx.set(counterRef, { count: number, date: day, lastUpdated: FV.serverTimestamp() }, { merge: true });
    const tokenRef = db.collection("tokens").doc();
    tx.set(tokenRef, {
      patientId,
      patientName: patient.name,
      tokenNumber: number,
      status: "waiting",
      priority: priority || "normal",
      issuedAt: FV.serverTimestamp(),
      issuedBy: state.user.uid
    });
  });
  await log("token_generation", `Ficha #${number} para ${patient.name}`);
  toast(`Ficha #${number} generada para ${patient.name}.`);
}

async function updateTokenStatus(id, status) {
  const t = state.tokens.find((x) => x.id === id);
  const patch = { status };
  if (status === "in-progress") patch.consultedBy = state.user.uid;
  if (status === "completed") {
    patch.consultedBy = state.user.uid;
    patch.consultedAt = FV.serverTimestamp();
  }
  await db.collection("tokens").doc(id).update(patch);
  await log("token_status", `Ficha #${t?.tokenNumber ?? ""} → ${TOKEN_STATUS[status] || status}`);
  toast("Ficha actualizada.");
  await refresh();
}

/* ============ Recetas ============ */
function renderPrescriptions(main) {
  const list = state.prescriptions;
  main.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Recetas</h2>
        <p>${list.length} ${list.length === 1 ? "receta registrada" : "recetas registradas"}</p>
      </div>
      <div class="page-actions">
        ${isDoctor() ? `<button class="btn primary" id="add-rx">${icon("plus")} Crear receta</button>` : ""}
      </div>
    </div>
    <section class="card">
      ${list.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Paciente</th><th>Diagnóstico</th><th>Medicamentos</th><th>Fecha</th><th></th></tr></thead>
            <tbody>
              ${list.map((rx) => {
                const meds = Array.isArray(rx.medications) ? rx.medications : [];
                return `<tr>
                  <td><div class="cell-main"><span class="avatar">${esc(initials(rx.patientName))}</span><div><strong>${esc(rx.patientName || "—")}</strong><span>${esc(fmtDate(rx.createdAt))}</span></div></div></td>
                  <td>${esc(rx.diagnosis || "—")}</td>
                  <td>${meds.length} ${meds.length === 1 ? "medicamento" : "medicamentos"}</td>
                  <td>${esc(fmtDate(rx.createdAt))}</td>
                  <td><button class="btn ghost small" data-view-rx="${esc(rx.id)}">Ver</button></td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>` : `<div class="empty">No hay recetas registradas.<br>${isDoctor() ? "Usa “Crear receta” para añadir la primera." : "El doctor puede crear recetas desde su cuenta."}</div>`}
    </section>`;

  $("#add-rx")?.addEventListener("click", () => openPrescriptionForm());
  $$("[data-view-rx]", main).forEach((btn) => {
    btn.addEventListener("click", () => {
      const rx = state.prescriptions.find((x) => x.id === btn.dataset.viewRx);
      if (rx) openPrescriptionDetail(rx);
    });
  });

  if (state.pendingPatientId && isDoctor()) {
    const id = state.pendingPatientId;
    state.pendingPatientId = null;
    setTimeout(() => openPrescriptionForm(id), 30);
  }
}

function medRow() {
  return `<div class="dynamic-row med-row">
    <div class="field"><label>Medicamento</label><input class="input" data-med="name" placeholder="Ej. Acetaminofén"></div>
    <div class="field"><label>Dosis</label><input class="input" data-med="dose" placeholder="500 mg"></div>
    <div class="field"><label>Frecuencia</label><input class="input" data-med="frequency" placeholder="Cada 8 h"></div>
    <div class="field"><label>Duración</label><input class="input" data-med="duration" placeholder="5 días"></div>
    <button type="button" class="icon-btn" data-remove-row aria-label="Quitar medicamento">${icon("x")}</button>
  </div>`;
}

function openPrescriptionDetail(rx) {
  const meds = Array.isArray(rx.medications) ? rx.medications : [];
  openModal({
    title: "Receta médica",
    body: `<dl class="detail-grid">
      <div><dt>Paciente</dt><dd>${esc(rx.patientName || "—")}</dd></div>
      <div><dt>Fecha</dt><dd>${esc(fmtDateTime(rx.createdAt))}</dd></div>
      <div class="full"><dt>Diagnóstico</dt><dd>${esc(rx.diagnosis || "—")}</dd></div>
      <div class="full"><dt>Medicamentos</dt><dd>${meds.length
        ? `<ul style="margin:0;padding-left:18px;line-height:1.8">${meds.map((m) =>
            `<li><strong>${esc(m.name || "")}</strong>${m.dose ? " · " + esc(m.dose) : ""}${m.frequency ? " · " + esc(m.frequency) : ""}${m.duration ? " · " + esc(m.duration) : ""}</li>`).join("")}</ul>`
        : "—"}</dd></div>
      <div class="full"><dt>Notas</dt><dd>${esc(rx.notes || "—")}</dd></div>
      <div><dt>Seguimiento</dt><dd>${esc(fmtDate(rx.followUpDate))}</dd></div>
    </dl>`,
    footer: `<button class="btn ghost" data-close>Cerrar</button>`
  });
}

/* ============ Facturación ============ */
function renderBilling(main) {
  const list = state.bills;
  const todayRevenue = list
    .filter((b) => b.status === "paid" && isToday(b.paidAt))
    .reduce((s, b) => s + (Number(b.total) || 0), 0);
  const pending = list.filter((b) => b.status === "pending");
  const paid = list.filter((b) => b.status === "paid");

  main.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Facturación y pagos</h2>
        <p>${list.length} ${list.length === 1 ? "factura registrada" : "facturas registradas"}</p>
      </div>
      <div class="page-actions">
        ${isReceptionist() ? `<button class="btn primary" id="add-bill">${icon("plus")} Crear factura</button>` : ""}
      </div>
    </div>

    <div class="stats">
      ${statCard("Ingresos de hoy", money(todayRevenue), "money", "teal", "Pagos recibidos")}
      ${statCard("Facturas generadas", list.length, "receipt", "blue", "En total")}
      ${statCard("Pendientes", pending.length, "clock", "amber", money(pending.reduce((s, b) => s + (Number(b.total) || 0), 0)) + " por cobrar")}
      ${statCard("Pagadas", paid.length, "checkCircle", "teal", money(paid.reduce((s, b) => s + (Number(b.total) || 0), 0)) + " cobrados")}
    </div>

    <section class="card">
      ${list.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Factura</th><th>Paciente</th><th>Monto</th><th>Estado</th><th>Método</th><th>Fecha</th><th></th></tr></thead>
            <tbody>
              ${list.map((b) => `
                <tr>
                  <td><strong>#${esc(b.id.slice(0, 8))}</strong></td>
                  <td>${esc(b.patientName || "—")}</td>
                  <td><strong>${money(b.total)}</strong><div class="sub">${(b.items || []).length} concepto(s)</div></td>
                  <td>${badge(b.status, BILL_STATUS)}</td>
                  <td>${esc(paymentLabel(b.paymentMethod))}</td>
                  <td>${esc(fmtDate(b.createdAt))}</td>
                  <td>
                    <div class="row-actions">
                      <button class="btn ghost small" data-view-bill="${esc(b.id)}">Ver</button>
                      ${isReceptionist() && b.status === "pending" ? `<button class="btn primary small" data-pay-bill="${esc(b.id)}">${icon("check")} Pagar</button>` : ""}
                    </div>
                  </td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>` : `<div class="empty">No hay facturas registradas.<br>${isReceptionist() ? "Usa “Crear factura” para generar la primera." : "La recepción puede crear facturas."}</div>`}
    </section>`;

  $("#add-bill")?.addEventListener("click", () => openBillForm());
  $$("[data-view-bill]", main).forEach((btn) => {
    btn.addEventListener("click", () => {
      const b = state.bills.find((x) => x.id === btn.dataset.viewBill);
      if (b) openBillDetail(b);
    });
  });
  $$("[data-pay-bill]", main).forEach((btn) => {
    btn.addEventListener("click", () => markBillPaid(btn.dataset.payBill));
  });
}

function paymentLabel(method) {
  return { cash: "Efectivo", card: "Tarjeta", transfer: "Transferencia" }[method] || method || "—";
}

function billRow() {
  return `<div class="dynamic-row bill-row bill-item">
    <div class="field"><label>Descripción</label><input class="input" data-bill="description" placeholder="Consulta"></div>
    <div class="field"><label>Cant.</label><input class="input" data-bill="quantity" type="number" min="1" value="1"></div>
    <div class="field"><label>Precio</label><input class="input" data-bill="unitPrice" type="number" min="0" step="0.01" value="0"></div>
    <div class="field"><label>Total</label><input class="input" data-bill="total" readonly value="$0.00"></div>
    <button type="button" class="icon-btn" data-remove-row aria-label="Quitar concepto">${icon("x")}</button>
  </div>`;
}

function updateBillTotals(form) {
  const rows = $$(".bill-item", form);
  let subtotal = 0;
  rows.forEach((row) => {
    const qty = Number($('[data-bill="quantity"]', row).value) || 0;
    const price = Number($('[data-bill="unitPrice"]', row).value) || 0;
    const line = qty * price;
    subtotal += line;
    $('[data-bill="total"]', row).value = money(line);
  });
  const taxPct = Number(form.elements.tax.value) || 0;
  const discountPct = Number(form.elements.discount.value) || 0;
  const tax = subtotal * taxPct / 100;
  const discount = subtotal * discountPct / 100;
  const total = subtotal + tax - discount;
  const set = (id, value) => { const el = $(id, form); if (el) el.textContent = money(value); };
  set("#bill-subtotal", subtotal);
  set("#bill-tax", tax);
  set("#bill-discount", discount);
  set("#bill-total", total);
  return { subtotal, tax, discount, total };
}

function openBillDetail(b) {
  const items = Array.isArray(b.items) ? b.items : [];
  openModal({
    title: `Factura #${b.id.slice(0, 8)}`,
    body: `
      <dl class="detail-grid" style="margin-bottom:18px">
        <div><dt>Paciente</dt><dd>${esc(b.patientName || "—")}</dd></div>
        <div><dt>Estado</dt><dd>${badge(b.status, BILL_STATUS)}</dd></div>
        <div><dt>Método de pago</dt><dd>${esc(paymentLabel(b.paymentMethod))}</dd></div>
        <div><dt>Fecha</dt><dd>${esc(fmtDateTime(b.createdAt))}</dd></div>
      </dl>
      <div class="table-wrap" style="margin:0;padding:0">
        <table style="min-width:0">
          <thead><tr><th>Concepto</th><th>Cant.</th><th>Precio</th><th>Total</th></tr></thead>
          <tbody>
            ${items.map((i) => `<tr><td>${esc(i.description || "—")}</td><td>${esc(i.quantity ?? 1)}</td><td>${money(i.unitPrice)}</td><td>${money(i.total)}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
      <div class="total-box" style="margin-top:14px">
        <span>Subtotal: <strong>${money(b.subtotal)}</strong></span>
        <span>Impuesto: <strong>${money(b.tax)}</strong></span>
        <span>Descuento: <strong>${money(b.discount)}</strong></span>
        <span>Total: <strong>${money(b.total)}</strong></span>
      </div>`,
    footer: `<button class="btn ghost" data-close>Cerrar</button>
      ${isReceptionist() && b.status === "pending" ? `<button class="btn primary" id="pay-from-detail">${icon("check")} Marcar pagada</button>` : ""}`
  });
  $("#pay-from-detail")?.addEventListener("click", async () => {
    await markBillPaid(b.id);
    closeModal();
  });
}

async function markBillPaid(id) {
  const b = state.bills.find((x) => x.id === id);
  await db.collection("bills").doc(id).update({ status: "paid", paidAt: FV.serverTimestamp() });
  await log("bill_paid", `Factura de ${b?.patientName || "paciente"} marcada como pagada`);
  toast("Factura marcada como pagada.");
  await refresh();
}

/* ============ Citas ============ */
const APPT_TYPE = { consultation: "Consulta", followup: "Seguimiento", emergency: "Emergencia", other: "Otro" };

function renderAppointments(main) {
  const list = state.appointments;
  const today = list.filter((a) => isToday(a.date));
  const upcoming = list.filter((a) => {
    const d = toDate(a.date);
    return d && d.getTime() >= Date.now() && (a.status === "scheduled" || a.status === "confirmed");
  });
  const confirmed = list.filter((a) => a.status === "confirmed");
  const completed = list.filter((a) => a.status === "completed");

  main.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Citas</h2>
        <p>Agenda y gestiona las citas de los pacientes</p>
      </div>
      <div class="page-actions">
        ${isReceptionist() ? `<button class="btn primary" id="add-appt">${icon("plus")} Agendar cita</button>` : ""}
      </div>
    </div>

    <div class="stats">
      ${statCard("Citas de hoy", today.length, "calendar", "teal", "En la agenda")}
      ${statCard("Próximas", upcoming.length, "clock", "blue", "Por atender")}
      ${statCard("Confirmadas", confirmed.length, "checkCircle", "amber", "Con confirmación")}
      ${statCard("Completadas", completed.length, "check", "teal", "Atendidas")}
    </div>

    <section class="card">
      ${list.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Paciente</th><th>Fecha y hora</th><th>Tipo</th><th>Estado</th><th>Notas</th><th></th></tr></thead>
            <tbody>
              ${list.map((a) => `
                <tr>
                  <td><div class="cell-main"><span class="avatar">${esc(initials(a.patientName))}</span><div><strong>${esc(a.patientName || "—")}</strong><span>${esc(a.patientPhone || "")}</span></div></div></td>
                  <td><div>${esc(fmtDate(a.date))}</div><div class="sub">${esc(a.time || fmtTime(a.date))}</div></td>
                  <td>${esc(APPT_TYPE[a.type] || a.type || "—")}</td>
                  <td>${badge(a.status, APPT_STATUS)}</td>
                  <td><div class="sub" style="max-width:220px">${esc(a.notes || "—")}</div></td>
                  <td>
                    <div class="row-actions">
                      ${isReceptionist() && a.status === "scheduled" ? `<button class="btn soft small" data-appt="${esc(a.id)}" data-status="confirmed">Confirmar</button>` : ""}
                      ${isReceptionist() && a.status === "confirmed" ? `<button class="btn primary small" data-appt="${esc(a.id)}" data-status="completed">Completar</button>` : ""}
                      ${isReceptionist() && a.status !== "completed" && a.status !== "cancelled" ? `<button class="btn ghost small" data-appt="${esc(a.id)}" data-status="cancelled">Cancelar</button>` : ""}
                      ${(!isReceptionist() || a.status === "completed" || a.status === "cancelled") ? `<span class="sub">—</span>` : ""}
                    </div>
                  </td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>` : `<div class="empty">No hay citas agendadas.<br>${isReceptionist() ? "Usa “Agendar cita” para crear la primera." : "La recepción puede agendar citas."}</div>`}
    </section>`;

  $("#add-appt")?.addEventListener("click", () => openAppointmentForm());
  $$("[data-appt]", main).forEach((btn) => {
    btn.addEventListener("click", () => updateAppointmentStatus(btn.dataset.appt, btn.dataset.status));
  });
}

async function updateAppointmentStatus(id, status) {
  const a = state.appointments.find((x) => x.id === id);
  await db.collection("appointments").doc(id).update({ status });
  await log("appointment_status", `Cita de ${a?.patientName || "paciente"} → ${APPT_STATUS[status] || status}`);
  toast("Cita actualizada.");
  await refresh();
}

/* ============ Administración ============ */
function userPlanBadge(u) {
  const acc = accountState({ ...u, admin: u.admin === true });
  if (acc.label === "Administración") return `<span class="badge doctor">Admin</span>`;
  if (acc.label === "Premium") return `<span class="badge completed">Premium</span>`;
  if (acc.label === "Prueba gratis") return `<span class="badge scheduled">Prueba</span>`;
  if (u.blocked) return `<span class="badge cancelled">Bloqueada</span>`;
  return `<span class="badge pending">Vencida</span>`;
}

function userValidity(u) {
  const acc = accountState({ ...u, admin: u.admin === true });
  if (acc.label === "Administración") return "Acceso permanente";
  if (acc.label === "Premium") return `Hasta ${fmtDate(u.premiumUntil)} · ${daysLeft(u.premiumUntil)} días`;
  if (acc.label === "Prueba gratis") return `Hasta ${fmtDate(u.trialEndsAt)} · ${daysLeft(u.trialEndsAt)} días`;
  if (u.trialEndsAt) return `Venció el ${fmtDate(u.trialEndsAt)}`;
  return "Sin vigencia";
}

function renderAdmin(main) {
  const list = state.users;
  const premium = list.filter((u) => accountState({ ...u, admin: false }).label === "Premium").length;
  const trial = list.filter((u) => !u.admin && !u.blocked && accountState({ ...u, admin: false }).label === "Prueba gratis").length;
  const expired = list.filter((u) => !u.admin && accountState({ ...u, admin: false }).label === "Vencida").length;
  const blocked = list.filter((u) => !u.admin && u.blocked).length;
  const requests = state.paymentRequests.filter((r) => r.status === "pending");

  main.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Administración</h2>
        <p>${list.length} ${list.length === 1 ? "cuenta registrada" : "cuentas registradas"} · planes y accesos</p>
      </div>
      <div class="page-actions">
        <div class="search">
          ${icon("search")}
          <input id="admin-search" placeholder="Buscar por nombre o correo" autocomplete="off">
        </div>
      </div>
    </div>

    <div class="stats">
      ${statCard("Premium", premium, "shield", "teal", "Con plan activo")}
      ${statCard("En prueba", trial, "clock", "amber", "Dentro de los 15 días")}
      ${statCard("Vencidas", expired, "xCircle", "rose", "Sin plan premium")}
      ${statCard("Bloqueadas", blocked, "lock", "blue", "Bloqueo manual")}
    </div>

    <section class="card">
      <div class="card-head">
        <h3>Solicitudes de pago</h3>
        <span class="badge ${requests.length ? "pending" : "completed"}">${requests.length} ${requests.length === 1 ? "pendiente" : "pendientes"}</span>
      </div>
      ${requests.length ? `
        <div class="pay-requests">
          ${requests.map((r) => {
            const owner = list.find((u) => u.id === r.uid);
            const label = owner?.name || r.name || r.email || r.uid;
            return `<article class="pay-request">
              <div class="cell-main"><span class="avatar">${esc(initials(label))}</span><div><strong>${esc(label)}</strong><span>${esc(r.email || owner?.email || "")}</span></div></div>
              <div class="pay-request-note">
                <span>Avisó el ${esc(fmtDateTime(r.updatedAt || r.createdAt))}</span>
                ${r.note ? `<p>“${esc(r.note)}”</p>` : `<p class="sub">Sin nota adicional.</p>`}
              </div>
              <div class="row-actions">
                <a class="btn ghost small" href="${PREMIUM_PAYMENT_URL}" target="_blank" rel="noopener">${icon("money")} Ver PayPal</a>
                ${owner ? `<button class="btn soft small" data-approve="${esc(r.uid)}">${icon("check")} Activar premium</button>` : ""}
                <button class="btn danger small" data-dismiss="${esc(r.uid)}">Descartar</button>
              </div>
            </article>`;
          }).join("")}
        </div>` : `<div class="empty">No hay avisos de pago pendientes. Cuando un usuario pulse «Ya pagué», aparecerá aquí.</div>`}
    </section>

    <section class="card">
      <p class="sub" style="margin:0 0 14px">Verifica el pago en PayPal antes de activar Premium. Cada activación suma ${PREMIUM_DAYS} días.</p>
      ${list.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Cuenta</th><th>Rol</th><th>Plan</th><th>Vigencia</th><th>Estado</th><th></th></tr></thead>
            <tbody id="admin-body">
              ${list.map((u) => {
                const acc = accountState({ ...u, admin: u.admin === true });
                const isSelf = u.id === state.user.uid;
                const protectedRow = u.admin === true;
                const premiumActive = acc.label === "Premium";
                return `<tr data-search="${esc([u.name, u.email].join(" ").toLowerCase())}">
                  <td><div class="cell-main"><span class="avatar">${esc(initials(u.name || u.email))}</span><div><strong>${esc(u.name || "Sin nombre")}${isSelf ? " (tú)" : ""}</strong><span>${esc(u.email || "")}</span></div></div></td>
                  <td>${badge(u.role || "receptionist", { doctor: "Doctor", receptionist: "Recepción", admin: "Admin" })}</td>
                  <td>${userPlanBadge(u)}</td>
                  <td><div>${esc(userValidity(u))}</div><div class="sub">${acc.active ? "Acceso permitido" : "Acceso bloqueado"}</div></td>
                  <td>${u.blocked && !u.admin ? `<span class="badge cancelled">Bloqueada</span>` : `<span class="badge completed">Activa</span>`}</td>
                  <td>
                    <div class="row-actions">
                      ${protectedRow ? `<span class="sub">Cuenta protegida</span>` : `
                        <button class="btn soft small" data-plan="${esc(u.id)}" data-action="premium">${icon("shield")} Premium 30 días</button>
                        ${premiumActive ? "" : `<button class="btn ghost small" data-plan="${esc(u.id)}" data-action="trial">${icon("clock")} +15 días</button>`}
                        <button class="btn ${u.blocked ? "ghost" : "danger"} small" data-plan="${esc(u.id)}" data-action="${u.blocked ? "unblock" : "block"}">${u.blocked ? "Desbloquear" : "Bloquear"}</button>
                      `}
                    </div>
                  </td>
                </tr>`;
              }).join("")}
              <tr id="admin-no-results" hidden><td colspan="6"><div class="empty">No hay cuentas que coincidan con la búsqueda.</div></td></tr>
            </tbody>
          </table>
        </div>` : `<div class="empty">Todavía no hay cuentas registradas.</div>`}
    </section>`;

  const search = $("#admin-search");
  if (search) {
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      let visible = 0;
      $$("#admin-body tr[data-search]").forEach((row) => {
        const show = !q || row.dataset.search.includes(q);
        row.hidden = !show;
        if (show) visible++;
      });
      const empty = $("#admin-no-results");
      if (empty) empty.hidden = visible > 0;
    });
  }

  $$("[data-plan]", main).forEach((btn) => {
    btn.addEventListener("click", () => updateUserPlan(btn.dataset.plan, btn.dataset.action));
  });
  $$("[data-approve]", main).forEach((btn) => {
    btn.addEventListener("click", () => approvePayment(btn.dataset.approve));
  });
  $$("[data-dismiss]", main).forEach((btn) => {
    btn.addEventListener("click", () => dismissPayment(btn.dataset.dismiss));
  });
}

async function updateUserPlan(uid, action) {
  const u = state.users.find((x) => x.id === uid);
  if (!u) return;
  if (u.admin) {
    toast("Las cuentas de administración están protegidas.", "error");
    return;
  }
  const patch = { planUpdatedAt: FV.serverTimestamp(), planUpdatedBy: state.user.uid };
  const now = Date.now();
  const currentPremium = toDate(u.premiumUntil)?.getTime() || 0;
  const currentTrial = toDate(u.trialEndsAt)?.getTime() || 0;
  let message = "";
  if (action === "premium") {
    patch.plan = "premium";
    patch.blocked = false;
    patch.premiumUntil = new Date(Math.max(now, currentPremium) + PREMIUM_DAYS * 86400000);
    message = `${u.name || u.email}: +${PREMIUM_DAYS} días de premium (hasta ${fmtDate(patch.premiumUntil)}).`;
  } else if (action === "trial") {
    patch.plan = "trial";
    patch.blocked = false;
    patch.trialEndsAt = new Date(Math.max(now, currentTrial) + 15 * 86400000);
    message = `${u.name || u.email}: +15 días de prueba (hasta ${fmtDate(patch.trialEndsAt)}).`;
  } else if (action === "block") {
    patch.blocked = true;
    message = `${u.name || u.email}: cuenta bloqueada.`;
  } else if (action === "unblock") {
    patch.blocked = false;
    message = `${u.name || u.email}: cuenta desbloqueada.`;
  } else {
    return;
  }
  await db.collection("users").doc(uid).update(patch);
  await log("plan_update", message);
  toast(message);
  await refresh();
}

async function approvePayment(uid) {
  const u = state.users.find((x) => x.id === uid);
  if (!u) {
    toast("No se encontró el perfil de esa cuenta.", "error");
    return;
  }
  const currentPremium = toDate(u.premiumUntil)?.getTime() || 0;
  const premiumUntil = new Date(Math.max(Date.now(), currentPremium) + PREMIUM_DAYS * 86400000);
  await db.collection("users").doc(uid).update({
    plan: "premium",
    blocked: false,
    premiumUntil,
    planUpdatedAt: FV.serverTimestamp(),
    planUpdatedBy: state.user.uid
  });
  await db.collection("paymentRequests").doc(uid).delete().catch(() => {});
  await log("plan_update", `Pago confirmado: ${u.email}. +${PREMIUM_DAYS} días de premium hasta ${fmtDate(premiumUntil)}.`);
  toast(`${u.name || u.email}: premium activo hasta ${fmtDate(premiumUntil)}.`);
  await refresh();
}

async function dismissPayment(uid) {
  const u = state.users.find((x) => x.id === uid);
  await db.collection("paymentRequests").doc(uid).delete();
  await log("payment_dismissed", `Aviso de pago descartado: ${u?.email || uid}.`);
  toast("Solicitud descartada. El usuario puede volver a enviar el aviso.");
  await refresh();
}

/* ============ Ajustes ============ */
function renderSettings(main) {
  const u = state.user;
  const acc = accountState();
  main.innerHTML = `
    <div class="page-head">
      <div><h2>Ajustes</h2><p>Tu cuenta y la información de la clínica</p></div>
    </div>
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h3>Tu cuenta</h3></div>
        <div class="cell-main" style="margin-bottom:18px">
          <span class="avatar" style="width:52px;height:52px;font-size:16px">${esc(initials(u.name))}</span>
          <div><strong style="font-size:16px">${esc(u.name)}</strong><span>${esc(u.email)}</span></div>
        </div>
        <dl class="detail-grid">
          <div><dt>Rol</dt><dd>${badge(u.admin ? "admin" : u.role, { doctor: "Doctor", receptionist: "Recepción", admin: "Administración" })}</dd></div>
          <div><dt>Miembro desde</dt><dd>${esc(fmtDate(u.createdAt))}</dd></div>
          <div><dt>Plan</dt><dd>${esc(acc.label)}</dd></div>
          <div><dt>Vigencia</dt><dd>${esc(acc.detail)}</dd></div>
        </dl>
        ${!u.admin && acc.label !== "Premium" ? `
          <div class="plan-box" style="margin-top:14px">
            <div><span>Premium</span><strong>${PREMIUM_PRICE_LABEL} · ${PREMIUM_DAYS} días</strong></div>
          </div>
          ${state.myPaymentRequest?.status === "pending" ? `<div class="notice ok">${icon("checkCircle")}<div><strong>Aviso enviado</strong><br>Enviado el ${esc(fmtDateTime(state.myPaymentRequest.updatedAt || state.myPaymentRequest.createdAt))} — un administrador revisará tu pago.</div></div>` : ""}
          <p class="sub" style="margin-top:10px">Paga con PayPal y escribe el correo de tu cuenta en la nota. Después pulsa «Ya pagué»: un administrador confirmará el pago y activará tus ${PREMIUM_DAYS} días.</p>
          <div class="row-actions" style="margin-top:10px">
            <a class="btn soft" href="${PREMIUM_PAYMENT_URL}" target="_blank" rel="noopener">${icon("money")} Pagar premium (${PREMIUM_PRICE_LABEL})</a>
            <button class="btn ghost" id="settings-pay-notice">${icon("checkCircle")} ${state.myPaymentRequest?.status === "pending" ? "Ver aviso enviado" : "Ya pagué"}</button>
          </div>
        ` : ""}
        ${!u.admin && acc.label === "Premium" ? `<div class="notice ok" style="margin-top:14px">${icon("shield")}<div><strong>Premium activo</strong><br>${esc(acc.detail)}.</div></div>` : ""}
        <div class="row-actions" style="margin-top:20px">
          <button class="btn ghost" id="reset-pass">${icon("lock")} Cambiar contraseña</button>
          <button class="btn danger" id="logout-2">${icon("logout")} Cerrar sesión</button>
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h3>Datos de la clínica</h3></div>
        <div class="summary">
          <div><span>Pacientes</span><strong>${state.patients.length}</strong></div>
          <div><span>Fichas históricas</span><strong>${state.tokens.length}</strong></div>
          <div><span>Recetas</span><strong>${state.prescriptions.length}</strong></div>
          <div><span>Facturas</span><strong>${state.bills.length}</strong></div>
          <div><span>Citas</span><strong>${state.appointments.length}</strong></div>
        </div>
      </section>
    </div>`;

  $("#reset-pass").addEventListener("click", async () => {
    try {
      await auth.sendPasswordResetEmail(u.email);
      toast("Te enviamos un correo para cambiar la contraseña.");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  });
  $("#settings-pay-notice")?.addEventListener("click", () => openPaymentNotice(async () => {
    await refresh();
  }));
  $("#logout-2").addEventListener("click", logout);
}

/* ============ Formularios ============ */
function patientOptions(selectedId) {
  const list = [...state.patients].sort((a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""), "es"));
  return `<option value="">Selecciona un paciente</option>` +
    list.map((p) => `<option value="${esc(p.id)}" ${p.id === selectedId ? "selected" : ""}>${esc(p.name)}</option>`).join("");
}

function genderOptions(selected) {
  return Object.entries(GENDER)
    .map(([value, label]) => `<option value="${value}" ${selected === value ? "selected" : ""}>${label}</option>`)
    .join("");
}

function bloodOptions(selected) {
  return ["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
    .map((g) => `<option value="${g}" ${selected === g ? "selected" : ""}>${g || "Selecciona grupo sanguíneo"}</option>`)
    .join("");
}

function openPatientForm(patient = null) {
  const editing = Boolean(patient);
  const allergies = Array.isArray(patient?.allergies)
    ? patient.allergies.join(", ")
    : String(patient?.allergies || "");
  openModal({
    title: editing ? "Editar paciente" : "Registrar paciente",
    body: `<form id="modal-form" class="form-grid">
      <div class="form-section">Información personal</div>
      <div class="field full"><label>Nombre completo *</label><input class="input" name="name" required value="${esc(patient?.name || "")}" placeholder="Nombre y apellidos"></div>
      <div class="field"><label>Edad *</label><input class="input" name="age" type="number" min="0" max="120" required value="${esc(patient?.age ?? "")}"></div>
      <div class="field"><label>Género *</label><select class="select" name="gender" required>${genderOptions(patient?.gender)}</select></div>
      <div class="field"><label>Grupo sanguíneo</label><select class="select" name="bloodGroup">${bloodOptions(patient?.bloodGroup)}</select></div>
      <div class="field"><label>Teléfono *</label><input class="input" name="phone" type="tel" required value="${esc(patient?.phone || "")}" placeholder="+57 300 000 0000"></div>
      <div class="form-section">Contacto</div>
      <div class="field"><label>Correo electrónico</label><input class="input" name="email" type="email" value="${esc(patient?.email || "")}" placeholder="correo@ejemplo.com"></div>
      <div class="field"><label>Contacto de emergencia *</label><input class="input" name="emergencyContact" type="tel" required value="${esc(patient?.emergencyContact || "")}" placeholder="+57 300 000 0000"></div>
      <div class="field full"><label>Dirección *</label><textarea class="textarea" name="address" required placeholder="Dirección completa">${esc(patient?.address || "")}</textarea></div>
      <div class="form-section">Información médica</div>
      <div class="field full"><label>Alergias</label><input class="input" name="allergies" value="${esc(allergies)}" placeholder="Separadas por coma"></div>
      <div class="field full"><label>Historial médico</label><textarea class="textarea" name="medicalHistory" placeholder="Antecedentes relevantes">${esc(patient?.medicalHistory || "")}</textarea></div>
    </form>`,
    footer: `<button class="btn ghost" data-close>Cancelar</button>
      <button class="btn primary" type="submit" form="modal-form">${editing ? "Guardar cambios" : "Registrar paciente"}</button>`
  });

  const form = $("#modal-form");
  submitForm(form, async () => {
    const fd = new FormData(form);
    const data = {
      name: String(fd.get("name") || "").trim(),
      age: Number(fd.get("age")),
      gender: String(fd.get("gender") || "other"),
      bloodGroup: String(fd.get("bloodGroup") || ""),
      phone: String(fd.get("phone") || "").trim(),
      email: String(fd.get("email") || "").trim(),
      emergencyContact: String(fd.get("emergencyContact") || "").trim(),
      address: String(fd.get("address") || "").trim(),
      allergies: String(fd.get("allergies") || "").split(",").map((s) => s.trim()).filter(Boolean),
      medicalHistory: String(fd.get("medicalHistory") || "").trim()
    };
    if (!data.name) throw new Error("Escribe el nombre del paciente.");
    if (editing) {
      await db.collection("patients").doc(patient.id).update(data);
      await log("patient_update", `Paciente actualizado: ${data.name}`);
      toast("Paciente actualizado.");
    } else {
      data.registeredAt = FV.serverTimestamp();
      data.registeredBy = state.user.uid;
      await db.collection("patients").add(data);
      await log("patient_registration", `Paciente registrado: ${data.name}`);
      toast("Paciente registrado.");
    }
    closeModal();
    await refresh();
  });
}

function openPatientDetail(p) {
  const allergies = Array.isArray(p.allergies)
    ? p.allergies
    : String(p.allergies || "").split(",").map((s) => s.trim()).filter(Boolean);
  openModal({
    title: p.name,
    body: `<dl class="detail-grid">
      <div><dt>Edad</dt><dd>${esc(p.age ?? "—")} años</dd></div>
      <div><dt>Género</dt><dd>${esc(GENDER[p.gender] || p.gender || "—")}</dd></div>
      <div><dt>Grupo sanguíneo</dt><dd>${esc(p.bloodGroup || "—")}</dd></div>
      <div><dt>Teléfono</dt><dd>${esc(p.phone || "—")}</dd></div>
      <div><dt>Correo</dt><dd>${esc(p.email || "—")}</dd></div>
      <div><dt>Contacto de emergencia</dt><dd>${esc(p.emergencyContact || "—")}</dd></div>
      <div class="full"><dt>Dirección</dt><dd>${esc(p.address || "—")}</dd></div>
      <div class="full"><dt>Alergias</dt><dd>${allergies.length ? esc(allergies.join(", ")) : "Ninguna registrada"}</dd></div>
      <div class="full"><dt>Historial médico</dt><dd>${esc(p.medicalHistory || "—")}</dd></div>
      <div><dt>Registrado</dt><dd>${esc(fmtDateTime(p.registeredAt))}</dd></div>
    </dl>`,
    footer: `<button class="btn ghost" data-close>Cerrar</button>
      ${isReceptionist() ? `<button class="btn ghost" id="edit-patient">${icon("edit")} Editar</button>` : ""}
      <button class="btn ghost" id="gen-token">${icon("ticket")} Generar ficha</button>
      ${isDoctor() ? `<button class="btn primary" id="new-rx">${icon("file")} Crear receta</button>` : ""}`
  });
  $("#edit-patient")?.addEventListener("click", () => { closeModal(); openPatientForm(p); });
  $("#gen-token")?.addEventListener("click", () => {
    closeModal();
    state.pendingPatientId = p.id;
    navigate("tokens");
  });
  $("#new-rx")?.addEventListener("click", () => {
    closeModal();
    state.pendingPatientId = p.id;
    navigate("prescriptions");
  });
}

function openTokenForm(preselectId) {
  if (!state.patients.length) {
    toast("Primero registra un paciente.", "error");
    return;
  }
  openModal({
    title: "Generar ficha",
    narrow: true,
    body: `<form id="modal-form" class="form-grid">
      <div class="field full"><label>Paciente *</label><select class="select" name="patientId" required>${patientOptions(preselectId)}</select></div>
      <div class="field full"><label>Prioridad</label><select class="select" name="priority">
        <option value="normal">Normal</option>
        <option value="urgent">Urgente</option>
      </select></div>
    </form>`,
    footer: `<button class="btn ghost" data-close>Cancelar</button>
      <button class="btn primary" type="submit" form="modal-form">Generar ficha</button>`
  });
  const form = $("#modal-form");
  submitForm(form, async () => {
    const fd = new FormData(form);
    await generateToken(String(fd.get("patientId") || ""), String(fd.get("priority") || "normal"));
    closeModal();
    await refresh();
  });
}

function openPrescriptionForm(preselectId) {
  if (!state.patients.length) {
    toast("Primero registra un paciente.", "error");
    return;
  }
  openModal({
    title: "Crear receta",
    body: `<form id="modal-form" class="form-grid">
      <div class="field full"><label>Paciente *</label><select class="select" name="patientId" required>${patientOptions(preselectId)}</select></div>
      <div class="field full"><label>Diagnóstico *</label><input class="input" name="diagnosis" required placeholder="Ej. Infección respiratoria aguda"></div>
      <div class="form-section">Medicamentos</div>
      <div class="full" id="meds">${medRow()}</div>
      <div class="full"><button type="button" class="btn ghost small" id="add-med">${icon("plus")} Agregar medicamento</button></div>
      <div class="field full"><label>Notas</label><textarea class="textarea" name="notes" placeholder="Indicaciones adicionales"></textarea></div>
      <div class="field"><label>Fecha de seguimiento</label><input class="input" name="followUpDate" type="date"></div>
    </form>`,
    footer: `<button class="btn ghost" data-close>Cancelar</button>
      <button class="btn primary" type="submit" form="modal-form">Guardar receta</button>`
  });

  const form = $("#modal-form");
  const meds = $("#meds");
  $("#add-med").addEventListener("click", () => meds.insertAdjacentHTML("beforeend", medRow()));
  form.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-remove-row]");
    if (!rm) return;
    const rows = $$(".med-row", form);
    if (rows.length > 1) rm.closest(".med-row").remove();
    else toast("Debe quedar al menos un medicamento.", "error");
  });

  submitForm(form, async () => {
    const fd = new FormData(form);
    const patientId = String(fd.get("patientId") || "");
    const patient = state.patients.find((p) => p.id === patientId);
    if (!patient) throw new Error("Selecciona un paciente.");
    const diagnosis = String(fd.get("diagnosis") || "").trim();
    if (!diagnosis) throw new Error("Escribe el diagnóstico.");
    const medications = $$(".med-row", form).map((row) => ({
      name: $('[data-med="name"]', row).value.trim(),
      dose: $('[data-med="dose"]', row).value.trim(),
      frequency: $('[data-med="frequency"]', row).value.trim(),
      duration: $('[data-med="duration"]', row).value.trim()
    })).filter((m) => m.name);
    if (!medications.length) throw new Error("Agrega al menos un medicamento.");
    const followUp = String(fd.get("followUpDate") || "");
    await db.collection("prescriptions").add({
      patientId,
      patientName: patient.name,
      diagnosis,
      medications,
      notes: String(fd.get("notes") || "").trim(),
      followUpDate: followUp ? new Date(followUp + "T12:00:00") : null,
      createdAt: FV.serverTimestamp(),
      createdBy: state.user.uid
    });
    await log("prescription_created", `Receta para ${patient.name}: ${diagnosis}`);
    toast("Receta guardada.");
    closeModal();
    await refresh();
  });
}

function openBillForm() {
  if (!state.patients.length) {
    toast("Primero registra un paciente.", "error");
    return;
  }
  openModal({
    title: "Crear factura",
    body: `<form id="modal-form" class="form-grid">
      <div class="field full"><label>Paciente *</label><select class="select" name="patientId" required>${patientOptions()}</select></div>
      <div class="form-section">Conceptos</div>
      <div class="full" id="bill-items">${billRow()}</div>
      <div class="full"><button type="button" class="btn ghost small" id="add-bill-item">${icon("plus")} Agregar concepto</button></div>
      <div class="field"><label>Impuesto (%)</label><input class="input" name="tax" type="number" min="0" max="100" step="0.01" value="0"></div>
      <div class="field"><label>Descuento (%)</label><input class="input" name="discount" type="number" min="0" max="100" step="0.01" value="0"></div>
      <div class="field"><label>Método de pago</label><select class="select" name="paymentMethod">
        <option value="cash">Efectivo</option>
        <option value="card">Tarjeta</option>
        <option value="transfer">Transferencia</option>
      </select></div>
      <div class="total-box">
        <span>Subtotal: <strong id="bill-subtotal">$0.00</strong></span>
        <span>Impuesto: <strong id="bill-tax">$0.00</strong></span>
        <span>Descuento: <strong id="bill-discount">$0.00</strong></span>
        <span>Total: <strong id="bill-total">$0.00</strong></span>
      </div>
    </form>`,
    footer: `<button class="btn ghost" data-close>Cancelar</button>
      <button class="btn primary" type="submit" form="modal-form">Guardar factura</button>`
  });

  const form = $("#modal-form");
  const items = $("#bill-items");
  $("#add-bill-item").addEventListener("click", () => {
    items.insertAdjacentHTML("beforeend", billRow());
    updateBillTotals(form);
  });
  form.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-remove-row]");
    if (!rm) return;
    const rows = $$(".bill-item", form);
    if (rows.length > 1) {
      rm.closest(".bill-item").remove();
      updateBillTotals(form);
    } else {
      toast("Debe quedar al menos un concepto.", "error");
    }
  });
  form.addEventListener("input", () => updateBillTotals(form));
  updateBillTotals(form);

  submitForm(form, async () => {
    const fd = new FormData(form);
    const patientId = String(fd.get("patientId") || "");
    const patient = state.patients.find((p) => p.id === patientId);
    if (!patient) throw new Error("Selecciona un paciente.");
    const billItems = $$(".bill-item", form).map((row) => {
      const description = $('[data-bill="description"]', row).value.trim();
      const quantity = Number($('[data-bill="quantity"]', row).value) || 0;
      const unitPrice = Number($('[data-bill="unitPrice"]', row).value) || 0;
      return { description, quantity, unitPrice, total: quantity * unitPrice };
    }).filter((i) => i.description);
    if (!billItems.length) throw new Error("Agrega al menos un concepto con descripción.");
    const totals = updateBillTotals(form);
    await db.collection("bills").add({
      patientId,
      patientName: patient.name,
      items: billItems,
      subtotal: totals.subtotal,
      tax: totals.tax,
      discount: totals.discount,
      total: totals.total,
      paymentMethod: String(fd.get("paymentMethod") || "cash"),
      status: "pending",
      createdAt: FV.serverTimestamp(),
      createdBy: state.user.uid
    });
    await log("bill_created", `Factura para ${patient.name}: ${money(totals.total)}`);
    toast("Factura creada.");
    closeModal();
    await refresh();
  });
}

function openAppointmentForm() {
  if (!state.patients.length) {
    toast("Primero registra un paciente.", "error");
    return;
  }
  const today = localDateKey(new Date());
  openModal({
    title: "Agendar cita",
    body: `<form id="modal-form" class="form-grid">
      <div class="field full"><label>Paciente *</label><select class="select" name="patientId" required>${patientOptions()}</select></div>
      <div class="field"><label>Fecha *</label><input class="input" name="date" type="date" required min="${today}" value="${today}"></div>
      <div class="field"><label>Hora *</label><input class="input" name="time" type="time" required value="09:00"></div>
      <div class="field"><label>Tipo</label><select class="select" name="type">
        <option value="consultation">Consulta</option>
        <option value="followup">Seguimiento</option>
        <option value="emergency">Emergencia</option>
        <option value="other">Otro</option>
      </select></div>
      <div class="field full"><label>Notas</label><textarea class="textarea" name="notes" placeholder="Motivo de la cita"></textarea></div>
    </form>`,
    footer: `<button class="btn ghost" data-close>Cancelar</button>
      <button class="btn primary" type="submit" form="modal-form">Agendar cita</button>`
  });

  const form = $("#modal-form");
  submitForm(form, async () => {
    const fd = new FormData(form);
    const patientId = String(fd.get("patientId") || "");
    const patient = state.patients.find((p) => p.id === patientId);
    if (!patient) throw new Error("Selecciona un paciente.");
    const date = String(fd.get("date") || "");
    const time = String(fd.get("time") || "");
    if (!date || !time) throw new Error("Elige fecha y hora.");
    const dt = new Date(`${date}T${time}:00`);
    if (isNaN(dt.getTime())) throw new Error("La fecha u hora no es válida.");
    await db.collection("appointments").add({
      patientId,
      patientName: patient.name,
      patientPhone: patient.phone || "",
      date: dt,
      time: dt.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }),
      type: String(fd.get("type") || "consultation"),
      status: "scheduled",
      notes: String(fd.get("notes") || "").trim(),
      createdAt: FV.serverTimestamp(),
      createdBy: state.user.uid
    });
    await log("appointment_created", `Cita para ${patient.name} el ${fmtDateTime(dt)}`);
    toast("Cita agendada.");
    closeModal();
    await refresh();
  });
}

/* ============ Rutas ============ */
const RENDERERS = {
  dashboard: renderDashboard,
  patients: renderPatients,
  tokens: renderTokens,
  prescriptions: renderPrescriptions,
  billing: renderBilling,
  appointments: renderAppointments,
  admin: renderAdmin,
  settings: renderSettings
};
