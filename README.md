# CasaDensueños · Tienda + panel (versión gratuita)

- **Página**: GitHub Pages (carpeta `site/`, se publica sola con `.github/workflows/pages.yml`).
- **Base de datos, fotos y acceso del administrador**: Supabase (proyecto `casadensuenos`).
- No hay servidor: todo es estático y habla directo con Supabase.

## Estructura
```
site/                  tienda (index.html) y panel (admin.html)
site/js/common.js      conexión a Supabase (URL y clave pública)
scripts/build-pages.mjs  arma _site y crea /p/<id>/ para la vista previa en WhatsApp
supabase/schema.sql    tablas, seguridad y funciones (ya aplicado)
```

## Administradores
Solo pueden entrar los correos de la tabla `admins` en Supabase y que existan en
*Authentication → Users*. Para agregar uno:
1. Supabase → Authentication → Users → **Add user** (marca *Auto Confirm User*).
2. SQL Editor: `insert into admins (email) values ('correo@ejemplo.com');`

## Publicación
Cada `git push` a `main` (o a `migracion-supabase`) publica la página. Además se
publica sola cada 6 horas para actualizar las vistas previas de los productos y
mantener activa la base de datos gratuita.

Variables del repositorio (Settings → Secrets and variables → Actions → Variables):
- `CUSTOM_DOMAIN` = `casadensuenos.asysweb.com` (cuando el dominio ya apunte a GitHub)
- `SITE_URL` = `https://casadensuenos.asysweb.com`
