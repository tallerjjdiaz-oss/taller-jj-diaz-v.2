# Taller J.J Díaz · Facturación

App web (instalable en ordenador y móvil) para el taller de chapa y pintura **Taller J.J Díaz**:
facturas, presupuestos, facturas rectificativas, órdenes de trabajo con fotos y firma del cliente,
agenda de clientes con sus vehículos, usuarios con roles y copia de seguridad. Impuesto: **IGIC**.

Versión 3 (diciembre 2026): rehecha desde cero con un diseño nuevo, con las mismas funciones que la versión anterior.

## Dónde se guardan los datos

| Modo | Cuándo | Dónde |
|---|---|---|
| **Archivo cifrado** (actual) | Sin claves de Supabase | En una **carpeta que eliges tú** (por ejemplo, en Google Drive), cifrado con una contraseña maestra. Guía: [`GUIA-ARCHIVO.md`](GUIA-ARCHIVO.md) |
| Nube (preparado, apagado) | Si algún día se ponen `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` | En Supabase. Guía: [`supabase/GUIA.md`](supabase/GUIA.md) |

La app elige el modo sola al compilarse.

## Estructura

```
src/                 Código de la app (React + TypeScript)
  store.ts           Datos, cálculos (IGIC al céntimo), numeración, copia de seguridad
  vault.ts           Bóveda: carpeta + cifrado AES-256, fotos aparte, fusión de cambios entre dispositivos
  vaultui.tsx        Pantallas de primera vez (crear/abrir carpeta) y desbloqueo
  cloud.ts           Capa de Supabase (solo se carga en modo nube)
  pages.tsx          Facturas, Clientes, Administración, acceso
  forms.tsx          Formularios: factura/presupuesto, orden de trabajo, cliente, usuario, firma
  views.tsx          Vista de documentos y acciones (cobrar, pasar a factura, rectificar…)
  docs.tsx           Documento A4 (siempre en una hoja), impresión, PDF, envío por WhatsApp/correo
public/              Manifest, service worker, iconos y alerta "¿Instalar la app?"
supabase/
  migrations/        Esquema completo de la base de datos (un solo archivo)
  functions/usuarios Función segura para crear usuarios, cambiar contraseñas y borrarlos
  opcional/          Empezar de cero (borra todos los datos) y texto de protección de datos
  GUIA.md            Paso a paso para conectar Supabase
.github/workflows/   Publicación automática en GitHub Pages
```

## Probar en tu ordenador

Necesitas [Node.js](https://nodejs.org) 20 o superior.

```bash
npm install
npm run dev          # abre http://localhost:5173
```

El modo archivo funciona tal cual. Para probar el modo nube, copia `.env.example` como `.env` y rellena los dos valores.

## Compilar

```bash
npm run build          # carpeta dist/ para publicar
npm run build:single   # un único index.html con todo dentro
```

## Publicar en GitHub Pages

1. Sube este repositorio a GitHub (rama `main`).
2. En GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. No hace falta configurar nada más: sin secretos de Supabase se publica en modo archivo cifrado.
4. Cada vez que subas cambios a `main`, la acción *Publicar en GitHub Pages* compila y publica sola.
   La dirección será `https://USUARIO.github.io/NOMBRE-DEL-REPO/`.

La app funciona dentro de una subcarpeta (rutas relativas) y también con un dominio propio.

## Instalar como app

Al abrirla en el navegador aparece la alerta **«¿Instalar J.J Díaz?»**:
- Chrome / Edge (ordenador y Android): botón **Instalar**.
- iPhone / iPad: Apple no deja instalar desde la web con un botón. La alerta explica los pasos (Compartir → Añadir a pantalla de inicio).

Una vez instalada, al abrirla pide **crear la carpeta de datos** o **abrir una existente**. La instalación necesita HTTPS (GitHub Pages ya lo tiene).

## Puesta en marcha

La app arranca **vacía**. Al abrirla por primera vez en un dispositivo pide **crear datos nuevos** (elegir o crear una carpeta y poner la contraseña maestra) o **abrir datos existentes** (la carpeta creada en otro dispositivo). Después se crea el usuario administrador. Todo en [`GUIA-ARCHIVO.md`](GUIA-ARCHIVO.md).

## Reglas importantes (también las hace cumplir la base de datos)

- Las facturas y los presupuestos **no se borran**. Una factura emitida no se modifica: se corrige con una **rectificativa** (serie REC).
- Numeración independiente: `FAC-AAAA-0001`, `PRE-AAAA-0001`, `REC-AAAA-0001`, `OT-AAAA-0001`.
- Un presupuesto puede pasar a factura (recibe el siguiente número de factura y la fecha de hoy); una factura nunca vuelve a presupuesto.
- IGIC 7 % por defecto, personalizable por documento y por línea (también exento, con motivo).
- Rol **Taller**: solo órdenes de trabajo y presupuestos. Solo un administrador gestiona usuarios y empresa.
