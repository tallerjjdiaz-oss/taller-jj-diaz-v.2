// Función "usuarios" — crea usuarios, cambia contraseñas y borra usuarios.
// Solo la puede usar un ADMINISTRADOR con sesión iniciada.
// Necesita la clave de servicio (service_role), que Supabase pone sola en las funciones:
// nunca va dentro de la app.
//
// Acciones (body JSON):
//   { action: "crear",    email, password, nombre, rol }   rol: administrador | usuario | taller
//   { action: "password", id, password }
//   { action: "borrar",   id }
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const res = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const ROLES = ["administrador", "usuario", "taller"];
const MIN_PASS = 8;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return res({ error: "Método no permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth = req.headers.get("Authorization") || "";

  // 1) ¿Quién llama? Debe ser un administrador
  const asUser = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: who } = await asUser.auth.getUser();
  if (!who?.user) return res({ error: "Inicia sesión de nuevo." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: me } = await admin.from("profiles").select("rol").eq("id", who.user.id).single();
  if (me?.rol !== "administrador") return res({ error: "Solo un administrador puede gestionar usuarios." }, 403);

  let b: any;
  try { b = await req.json(); } catch { return res({ error: "Petición no válida." }, 400); }

  try {
    if (b.action === "crear") {
      const email = String(b.email || "").trim().toLowerCase();
      const nombre = String(b.nombre || "").trim();
      const rol = ROLES.includes(b.rol) ? b.rol : "usuario";
      if (!email || !nombre) return res({ error: "Escribe el nombre y el correo." }, 400);
      if (String(b.password || "").length < MIN_PASS) return res({ error: `La contraseña debe tener al menos ${MIN_PASS} caracteres.` }, 400);
      const { data, error } = await admin.auth.admin.createUser({
        email, password: b.password, email_confirm: true, user_metadata: { nombre },
      });
      if (error) return res({ error: /already|registered|exists/i.test(error.message) ? "Ya existe un usuario con ese correo." : error.message }, 400);
      // El perfil lo crea el disparador handle_new_user; aquí se ajustan nombre y rol
      const { error: e2 } = await admin.from("profiles").update({ nombre, rol }).eq("id", data.user.id);
      if (e2) return res({ error: e2.message }, 400);
      return res({ ok: true, id: data.user.id });
    }

    if (b.action === "password") {
      if (!b.id) return res({ error: "Falta el usuario." }, 400);
      if (String(b.password || "").length < MIN_PASS) return res({ error: `La contraseña debe tener al menos ${MIN_PASS} caracteres.` }, 400);
      const { error } = await admin.auth.admin.updateUserById(b.id, { password: b.password });
      if (error) return res({ error: error.message }, 400);
      return res({ ok: true });
    }

    if (b.action === "borrar") {
      if (!b.id) return res({ error: "Falta el usuario." }, 400);
      if (b.id === who.user.id) return res({ error: "No puedes borrar el usuario con el que has entrado." }, 400);
      const { data: p } = await admin.from("profiles").select("rol").eq("id", b.id).single();
      if (p?.rol === "administrador") {
        const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("rol", "administrador");
        if ((count || 0) < 2) return res({ error: "Debe quedar al menos un administrador." }, 400);
      }
      const { error } = await admin.auth.admin.deleteUser(b.id); // el perfil se borra en cascada
      if (error) return res({ error: error.message }, 400);
      return res({ ok: true });
    }

    return res({ error: "Acción desconocida." }, 400);
  } catch (e) {
    return res({ error: (e as Error).message || String(e) }, 500);
  }
});
