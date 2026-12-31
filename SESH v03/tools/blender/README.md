# SESH Parks: add-on para diseñar parks en Blender

Funciona en Blender 4.2 o más nuevo (probado en 4.2 y 5.3). En 4.0 y 4.1 debería andar, sin probar.

## Instalar

1. Editar > Preferencias > Add-ons > flecha de arriba a la derecha > **Install from Disk** y elegir `sesh_parks.zip`.
2. En la vista 3D, tecla **N** > pestaña **SESH Parks**.

## Armar un park

1. **Empezar un park**: nombre, ancho y largo en metros (máximo 95 m de lado).
2. Opcional: **Cargar plano o foto aérea** y poner cuántos metros mide de ancho, para calcar un park real.
3. **Agregar** piezas: aparecen en el cursor 3D (Shift + clic derecho lo mueve). Se mueven con G, giran con R y se estiran con S; las medidas exactas están en **Pieza seleccionada**.
4. Decorado: cualquier modelo > **Usar lo seleccionado como decorado**. Con **Se choca** no se puede atravesar.
5. **Revisar** marca lo que andaría mal. Al tocar el nombre, selecciona la pieza.
6. **Exportar para SESH** guarda `nombre.park.json` y, si hay decorado, `nombre.glb`.
7. **Probarlo en el juego** abre `/parks`: se sueltan los dos archivos juntos y se patina.

## Qué hay que saber

- La física sale de las medidas de las piezas, no de la malla: si editás la malla de una pieza en modo edición, el juego no se entera. Solo el **Bowl de curva** se edita con Tab.
- Dos bowls que se tocan se unen solos, con su hip y el coping cortado.
- Quarters y rampas rectas giran de a 90°. Todo lo demás gira libre.
- Las piezas no van inclinadas. La bajada de barandas y hubbas se da con **Alto** y **Alto final**.
- Los bowls van siempre a nivel de piso (Z = 0).
- Todavía no hay: tubo, cradle, vert, entrepisos, techos, piletones inclinados, ni luces de noche.

## Para desarrollo

- `sesh_parks/` es el add-on. El .zip se arma con `python3 build.py`.
- `test_sesh_parks.py` lo prueba sin ventana y regenera `scripts/fixtures/`. Después: `npx tsx scripts/park-file-check.mts`.
- El juego lee el archivo con `lib/skate/maps/park-file.ts`. Si cambia el piso en `world.ts` o `types.ts`, hay que cambiar igual `sesh_parks/shapes.py`: el check los compara.
- Para sumar un park al juego falta el selector de mapas: NPCs, misiones, retos, récords y online están atados a Villa Luro.
