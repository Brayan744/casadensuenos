# CasaDensueños · Tienda + Panel administrativo

Tienda online de **CasaDensueños — Lencería para tu hogar** (Turbaco, Bolívar) con dos roles:

| Rol | Ruta | Qué hace |
|---|---|---|
| **Cliente** | `/` | Catálogo estilo marketplace: buscador, categorías, filtros por precio, orden, detalle de producto y botón de WhatsApp. Solo lectura. |
| **Administrador** | `/admin` | Inventario (precios, stock, fotos, categorías), buscador avanzado, punto de venta para el local físico, historial de ventas, totales y exportación a CSV. |

Hecho con **Node.js 22 + Express + SQLite integrado (`node:sqlite`)**: sin base de datos externa ni dependencias nativas. Los datos y las fotos subidas viven en `/app/data` (volumen persistente).

---

## Probar en tu PC

```bash
npm install
npm start
# Tienda:  http://localhost:3000
# Admin:   http://localhost:3000/admin   (usuario: admin · clave: casadensuenos2026)
```

Requiere Node 22.13 o superior.

---

## Subir a GitHub

```bash
cd casadensuenos-tienda
git init
git add .
git commit -m "Tienda CasaDensueños: catálogo + panel admin"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/casadensuenos-tienda.git
git push -u origin main
```

---

## Desplegar en Easypanel (proyecto `n8n_cv`)

1. Entra a Easypanel → proyecto **n8n_cv** → **+ (Nuevo servicio)** → **App**. Nómbrala `casadensuenos`.
2. **Source → GitHub**: elige el repo `casadensuenos-tienda`, rama `main`, ruta `/`.
3. **Build**: selecciona **Dockerfile** (ya viene en el repo).
4. **Environment** — pega esto y cambia los valores:
   ```
   ADMIN_USER=admin
   ADMIN_PASSWORD=una-clave-segura
   SESSION_SECRET=una-cadena-larga-y-aleatoria
   ```
5. **Mounts → Add Volume**: nombre `data`, mount path **`/app/data`**  ← importante, ahí quedan productos, ventas y fotos.
6. **Domains**: agrega tu dominio (o el subdominio que te da Easypanel) apuntando al **puerto 3000**.
7. Clic en **Deploy**.

La primera vez que arranca, carga automáticamente los productos sacados del Instagram (`seed/products.json`). Después todo se administra desde `/admin`.

### Actualizar
Haz `git push` y pulsa **Deploy** en Easypanel (o activa *Auto Deploy*). Los datos del volumen no se pierden.

### Copia de seguridad
Todo está en el volumen `/app/data` (`tienda.db` + carpeta `uploads/`). Descárgalo desde Easypanel o con `docker cp`.

---

## Estructura

```
server.js            API + servidor (Express + SQLite)
public/index.html    Tienda (cliente)
public/admin.html    Panel (administrador)
public/css/          Estilos (dorado del logo + crema)
public/js/           Lógica de tienda y panel
public/img/          Logo y fotos de productos
seed/products.json   Productos iniciales (del Instagram)
Dockerfile           Imagen para Easypanel
```

## Notas
- **Catálogo inicial:** 177 productos (167 del Instagram con foto + 10 nuevos de la lista de precios, sin foto). El stock es **3 de ejemplo** en todos: ajústalo en *Inventario*.
- **Precios por medida:** cada producto puede tener medidas (Sencilla, Doble, Queen, King…) con su precio. En la tienda se muestra “Desde $X” y el cliente elige la medida. En *Nueva venta*, al tocar un producto con medidas se elige cuál se vendió.
- **Con precio ya cargado:** Edredones tipo español (130k–160k), Edredones tipo español infantiles (130k–140k), Juegos de sábanas estampados (50k–70k), Toallas de cuerpo infantiles (40k), Toallas capucha infantil (70k), Toalla de mano (12k) y los 10 productos nuevos (Abullonado, Montreal, Sobrecama ANDREA, toallas, salidas de baño, relleno de almohada).
- **Sin precio (“Consultar precio”):** Edredones acolchados doble faz, decoración, cojines, navidad, pijamas, almohadas y los demás que no estaban en la lista. Ponles precio desde el panel.
- Al registrar una venta se descuenta el stock; al anular una venta, las unidades vuelven al inventario.
- Las fechas de ventas usan la hora de Colombia.
