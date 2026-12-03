# Clínica Vida y Salud

Aplicación web de gestión clínica: pacientes, fichas de atención, recetas, facturación y citas.

- **URL:** https://clinica-vida-y-salud.web.app
- **Firebase:** proyecto `clinica-vida-y-salud` (Auth + Firestore + Hosting)
- **Stack:** HTML, CSS y JavaScript del navegador con el SDK compat de Firebase. Sin build ni dependencias locales.

## Estructura

```
public/
  index.html     Punto de entrada
  styles.css     Estilos
  app.js         Lógica de la aplicación
firestore.rules  Reglas de seguridad de Firestore
firebase.json    Configuración de Hosting y Firestore
.firebaserc      Proyecto por defecto
```

## Roles

- **Recepción:** registra y actualiza pacientes, genera fichas, crea facturas y agenda citas.
- **Doctor:** consulta pacientes, gestiona fichas y crea recetas.
- **Administración:** además de lo anterior, gestiona cuentas, planes y bloqueos. Se activa con el campo `admin: true` en `users/{uid}` (solo desde la consola de Firebase).

El registro público crea cuentas de **recepción** con una prueba gratis de **15 días**. Las cuentas de doctor se asignan manualmente cambiando el campo `role` del documento en `users/{uid}`.

## Planes y bloqueo

- Al registrarse, la cuenta queda en `plan: "trial"` con `trialEndsAt` a 15 días.
- Al vencer la prueba, la cuenta se bloquea automáticamente: la app muestra una pantalla de aviso y las reglas de Firestore niegan el acceso a los datos clínicos.
- Un administrador puede, desde **Administración**:
  - activar **Premium por 30 días** (`plan: "premium"`, `premiumUntil`);
  - extender la prueba **15 días**;
  - **bloquear** o **desbloquear** una cuenta.
- Las cuentas con `admin: true` están protegidas y no se pueden bloquear desde el panel.
- Cada activación **suma** 30 días al premium existente; no reinicia el contador. La extensión de prueba también suma 15 días.
- **Pago manual con PayPal:** en la pantalla de vencimiento y en **Ajustes** aparece el botón “Pagar premium (2 USD)”. El enlace está en `public/app.js`:
  `https://paypal.me/pintaconmigo227/2USD`.
  El usuario paga escribiendo el correo de su cuenta en la nota de PayPal, muestra el comprobante a un administrador y este activa los 30 días desde **Administración**. El enlace es público (no es un secreto) y se puede cambiar sin tocar las reglas.
- Si más adelante se quiere cobro automático, el cambio de plan debe hacerse solo tras un evento de pago firmado y verificado en el servidor (por ejemplo, webhook de PayPal o Stripe). No se debe activar premium confiando solo en el navegador.

## Seguridad

- Todas las lecturas y escrituras se validan en el servidor con reglas de Firestore.
- Ningún dato privado se expone en respuestas públicas.
- No se guardan contraseñas, secretos ni credenciales en el repositorio.
- El registro no permite elegir rol ni declarar un correo distinto al de la cuenta autenticada.
- El plan, el vencimiento y el bloqueo solo los puede modificar un administrador.
- Las cuentas vencidas o bloqueadas no pueden leer ni escribir datos clínicos, aunque llamen directo a la API.

## Desarrollo local

La app es estática; sirve la carpeta `public` con cualquier servidor HTTP:

```bash
npx serve public
```

Abre `http://localhost:3000`. El dominio `localhost` debe estar autorizado en Firebase Auth (lo está por defecto).

## Despliegue

```bash
firebase deploy --only hosting
firebase deploy --only firestore:rules
```

## Colecciones de Firestore

`users`, `patients`, `tokens`, `prescriptions`, `bills`, `appointments`, `counters`, `auditLogs`.

## Nota

Este repositorio contiene el código fuente de la aplicación. La carpeta `node_modules` y los archivos locales de configuración no se versionan.
