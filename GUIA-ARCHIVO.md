# Datos en una carpeta, cifrados — guía de uso

La app guarda todo en **una carpeta que eliges tú**, cifrado con una **contraseña maestra**.
No hay servidor: los datos no salen de tus dispositivos (salvo que la carpeta esté en Google Drive).

```
Tu carpeta/
  facturas-jj-diaz.jjd    ← todos los datos (facturas, clientes, usuarios, empresa), cifrados
  fotos/                  ← una foto cifrada por archivo (órdenes de trabajo)
```

- **Cifrado**: AES-256-GCM. La contraseña maestra se convierte en clave con PBKDF2-SHA256 (600.000 iteraciones). Sin ella, quien tenga la carpeta solo ve datos ilegibles.
- **Si se olvida la contraseña maestra, los datos no se pueden recuperar.** Apúntala en un sitio seguro.
- Los **usuarios y roles** (Administrador, Usuario, Taller) van dentro del archivo: deciden qué ve cada persona. La protección de verdad es la contraseña maestra: los roles no son una barrera para quien ya la conoce.

## Navegadores

| Dispositivo | Navegador | Carpeta |
|---|---|---|
| Windows / Mac / Linux | Chrome o Edge | ✅ |
| Android | Chrome 132 o superior | ✅ (ver Android) |
| iPhone / iPad, Firefox | — | ❌ Apple y Firefox no lo permiten |

Sin carpeta, la app ofrece guardar los datos **cifrados en el propio navegador**. Ese modo no se comparte con otros dispositivos.

## Primera vez

1. Abre el enlace de la app y pulsa **Instalar** en el aviso (o menú del navegador → *Instalar aplicación*).
2. Abre la app instalada → **Crear datos nuevos** → elige o crea la carpeta.
3. Escribe la **contraseña maestra** (dos veces).
4. Crea el **usuario administrador**.

En el **otro dispositivo**: instala la app → **Abrir datos existentes** → elige la misma carpeta → contraseña maestra → entra con tu usuario.

Al volver a abrir la app solo se pide la contraseña maestra (cada dispositivo recuerda su usuario). **Salir** cierra los datos: la próxima vez pedirá contraseña y usuario.

## Mismos datos en el PC y en el móvil (Google Drive)

**PC (Windows)**
1. Instala **Google Drive para ordenadores** (<https://www.google.com/drive/download/>) e inicia sesión. Aparece la unidad **G:**.
2. Crea en **G:\Mi unidad\** una carpeta, por ejemplo `Facturas JJ Diaz`, y elígela en la app.
3. En Drive para ordenadores, marca esa carpeta como **disponible sin conexión** (clic derecho → Acceso sin conexión), para que siempre esté al día.

**Android**
- Opción A: en la app, **Abrir datos existentes** y busca en el selector la carpeta de Google Drive. No he podido comprobar que Chrome en Android deje elegir carpetas de Drive. Si aparece y guarda, ya está.
- Opción B (funciona siempre): instala una app de sincronización (por ejemplo **Autosync for Google Drive** o **FolderSync**) y configura la sincronización en ambos sentidos entre `Mi unidad/Facturas JJ Diaz` y una carpeta del móvil (por ejemplo `Documentos/Facturas JJ Diaz`). En la app elige **esa carpeta del móvil**.

**Cómo se evitan problemas al usar los dos a la vez**
- Antes de guardar, la app relee el archivo. Si el otro dispositivo cambió algo, **junta los cambios** registro a registro (gana el cambio más reciente) y no se pierde nada.
- Cada 8 segundos mira si el archivo cambió fuera y se actualiza sola.
- Si un documento nuevo coincide en número con uno que acaba de crear el otro dispositivo, recibe **el siguiente número libre** y se avisa.
- Google Drive tarda unos segundos en sincronizar. Si dos personas crean facturas **a la vez sin conexión**, puede quedar un número repetido. La app lo muestra con un **aviso fijo** en Facturas y un botón para dar número nuevo al más reciente.

## Copias de seguridad

*Administración → Datos y copia → Descargar copia de seguridad*: un único archivo `.jjd` cifrado con todo (fotos incluidas), que se abre con la contraseña maestra que había al hacerla. Guárdala **fuera** de la carpeta de datos (pendrive u otro disco).

Para restaurar: *Cargar una copia* → elige el archivo → contraseña → «Añadir lo que falta» o «Reemplazar todo».

## Cambiar la contraseña maestra

*Administración → Datos y copia → Cambiar contraseña maestra*. Vale para todos los dispositivos: los demás la pedirán la próxima vez que se abran (siguen guardando bien mientras tanto). Las copias antiguas se siguen abriendo con la contraseña de entonces.
