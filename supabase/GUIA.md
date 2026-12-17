# Conectar Supabase — paso a paso

Todo se hace desde la web de Supabase, sin instalar nada. Hay un camino alternativo con la CLI al final.

**Plan: empezar de cero.** Ni usuarios, ni facturas, ni clientes de antes: la app arranca vacía y el administrador lo creas tú (paso 3).

## 1. Elegir el proyecto

- **Proyecto nuevo** (lo más sencillo: ya está vacío, no hay nada que borrar): en <https://supabase.com/dashboard> pulsa **New project**. Nombre: `taller-jj-diaz`. Región: la más cercana (Europa). Guarda la contraseña de la base de datos en un sitio seguro. Sáltate el paso 2b.
- **Reutilizar el proyecto de antes**: haz el paso 2 y después el **2b** para borrarlo todo.

## 2. Crear las tablas (migración)

1. En el proyecto, abre **SQL Editor → New query**.
2. Abre el archivo `migrations/20261216000000_esquema_completo.sql`, copia **todo** su contenido y pégalo.
3. Pulsa **Run**. Debe terminar con *Success. No rows returned*.

Se puede ejecutar varias veces sin problema. Crea: usuarios y roles, empresa, clientes y vehículos, facturas/presupuestos y sus líneas, órdenes de trabajo con trabajos y fotos, envíos, numeración automática, reglas de seguridad (RLS) y los almacenes de archivos `empresa`, `fotos` y `pdfs`.

## 2b. Empezar de cero (solo si reutilizas el proyecto de antes)

> ⚠️ Borra para siempre todos los datos de ese proyecto. Si quieres guardar algo por si acaso, descarga antes una copia desde la app antigua (*Administración → Copia de seguridad*).

1. **SQL Editor → New query**: pega todo `opcional/empezar-de-cero.sql` y pulsa **Run**. Al final sale una fila de comprobación: todo a `0` y `empresa = 1`.
   Borra usuarios (y sus accesos), facturas, presupuestos, rectificativas, órdenes, clientes, vehículos, envíos y la numeración (la próxima factura será `FAC-AAAA-0001`). Los datos de la empresa vuelven a los iniciales.
2. **Storage**: los archivos (fotos de órdenes, logo, firma, PDF) no se pueden borrar por SQL. Supabase lo bloquea para no dejar archivos huérfanos. Entra en **Storage** y, en cada almacén (`fotos`, `empresa` y `pdfs`), abre el menú **⋯** del almacén y elige **Empty bucket** (o selecciona todo y bórralo). No borres los almacenes, solo vacíalos.
3. **Edge Functions**: si había una función `usuarios` antigua, no hace falta borrarla. El paso 4 la sustituye.

**Opcional**: `opcional/texto-proteccion-datos.sql` escribe el texto de protección de datos del pie de los documentos. Revisa antes el NIF y el correo que aparecen en él. También se puede escribir desde la app (*Administración → Empresa*).

## 3. Crear tu usuario administrador

1. **Authentication → Users → Add user → Create new user**.
2. Escribe el correo y una contraseña y marca **Auto Confirm User**.
3. El **primer** usuario que se crea en una base vacía pasa a ser **Administrador** automáticamente. El resto de usuarios (Usuario o Taller) los creas después desde la propia app, en *Administración → Usuarios*.

## 4. Desplegar la función `usuarios`

La necesita la app para crear usuarios, cambiar contraseñas y borrarlos de forma segura.

1. **Edge Functions → Deploy a new function → Via Editor**.
2. Nombre: `usuarios` (exactamente así).
3. Borra el código de ejemplo, pega el contenido de `functions/usuarios/index.ts` y pulsa **Deploy function**.
4. Deja activado **Verify JWT** (viene activado).

No hace falta configurar ninguna clave: Supabase da a la función la clave de servicio de forma automática, y esa clave nunca va dentro de la app.

Si el proyecto de antes ya tenía una función `usuarios`, esta la sustituye y es compatible con ella.

## 5. Copiar las claves para la app

En **Project Settings → API** (o **Data API**) copia:
- **Project URL** → `VITE_SUPABASE_URL`
- **anon public** / **publishable key** → `VITE_SUPABASE_ANON_KEY`

Esta clave es pública por diseño: lo que protege los datos son las reglas RLS de la migración. La **service_role** no se pone nunca en la app ni en GitHub.

## 6. Ponerlas en la app

- **Publicada en GitHub Pages**: en el repositorio, **Settings → Secrets and variables → Actions → New repository secret**. Crea los dos secretos y vuelve a lanzar la acción *Publicar en GitHub Pages* (pestaña **Actions → Run workflow**).
- **En tu ordenador**: copia `.env.example` como `.env` y rellénalo.

## 7. Comprobar

1. Abre la app: debe pedir **correo y contraseña** (si no los pide, sigue en modo local: revisa los secretos).
2. Entra con el usuario del paso 3.
3. *Administración → Empresa*: rellena los datos, el logo y la firma.
4. Crea un cliente y una factura de prueba y ábrela en otro dispositivo: debe aparecer.
   Ten en cuenta que esa factura de prueba ocupará el número `FAC-AAAA-0001`, y las facturas no se pueden borrar. Si quieres que tu primera factura real sea la 0001, prueba con un **presupuesto** (serie PRE) y vuelve a ejecutar el paso 2b antes de empezar a trabajar.

## Problemas frecuentes

| Mensaje | Solución |
|---|---|
| «Correo o contraseña incorrectos» | Revisa el usuario en Authentication → Users y que esté confirmado. |
| «Tu usuario no tiene perfil…» | El usuario se creó antes de ejecutar la migración. Bórralo en Authentication → Users y créalo de nuevo. |
| Mi usuario entra como «Usuario», no como Administrador | Ya había otro usuario cuando lo creaste. Ejecuta el paso 2b (borra todos) y crea el tuyo el primero. |
| «Function not found» al crear usuarios | Falta el paso 4 o el nombre no es exactamente `usuarios`. |
| «Tu usuario no tiene permiso…» | Es el rol: el rol Taller no ve facturas y solo un administrador gestiona usuarios y empresa. |

## Alternativa con la CLI de Supabase

```bash
npm i -g supabase
supabase login
supabase link --project-ref TU_REF     # el REF está en la URL del proyecto
supabase db push                       # aplica migrations/
supabase functions deploy usuarios
```
