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

El registro público solo puede crear cuentas de **recepción**. Las cuentas de doctor se asignan manualmente cambiando el campo `role` del documento en `users/{uid}` desde la consola de Firebase.

## Seguridad

- Todas las lecturas y escrituras se validan en el servidor con reglas de Firestore.
- Ningún dato privado se expone en respuestas públicas.
- No se guardan contraseñas, secretos ni credenciales en el repositorio.
- El registro no permite elegir rol ni declarar un correo distinto al de la cuenta autenticada.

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
