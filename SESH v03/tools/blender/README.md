# SESH Parks: add-on para diseñar parks en Blender

Funciona en Blender 4.2 o más nuevo (probado en 4.2 y 5.3). En 4.0 y 4.1 debería andar, sin probar.

## Instalar

1. Editar > Preferencias > Add-ons > flecha de arriba a la derecha > **Install from Disk** y elegir `sesh_parks.zip`.
   Si ya tenías una versión anterior, se instala encima.
2. En la vista 3D, tecla **N** > pestaña **SESH Parks**.

## Armar un park

1. **Empezar un park**: nombre, ancho y largo en metros (máximo 95 m de lado).
2. Opcional: **Cargar plano o foto aérea** y poner cuántos metros mide de ancho, para calcar un park real.
3. **Agregar** piezas: aparecen en el cursor 3D (Shift + clic derecho lo mueve). Se mueven con G, giran con R y se estiran con S; las medidas exactas están en **Pieza seleccionada**.
4. Decorado: cualquier modelo > **Usar lo seleccionado como decorado**. Con **Se choca** no se puede atravesar.
5. **Probar en el juego** abre el park en el navegador, con los personajes y la física. Ver abajo.
6. **Revisar** marca lo que andaría mal. Al tocar el nombre, selecciona la pieza.
7. **Exportar para SESH** guarda `nombre.park.json` y, si hay decorado, `nombre.glb`.

## Probar mientras diseñás

- **Probar en el juego** corre en tu compu, adentro del add-on: no usa internet, ni el repo, ni Vercel. Blender tiene que quedar abierto.
- Con **Actualizar solo**, cada cambio en Blender aparece en el juego en uno o dos segundos y seguís parado donde estabas.
- Se juega como el juego: misma física, escala de los personajes, luz, cámaras, filtros, combos, nitro (3 trucos en 5 segundos) y caídas. Arranca con un gato. Falta el sonido.
- Teclas: WASD andar, clic izquierdo y arrastrar para trucos, B bajarse de la tabla, V cámara, C cambia de personaje, T hora del día, R vuelve al inicio, 1 a 4 otros inicios.
- Joystick: enchufalo y apretá un botón. Palanca izquierda andar, derecha trucos y grinds, RT empujar, LB cámara, LT centrar la cámara, Back bajarse de la tabla, Start volver al inicio, cruceta para los botones de la pantalla.
- Mientras editás con Tab se actualizan las mallas libres. El decorado se actualiza al salir de Tab.

## Malla libre

El juego toma la forma del modelo tal cual.

- Cómo se crea: **Agregar > Malla libre**, o con una pieza o un modelo tuyo elegido, **Convertir en malla libre** (también desde Tab). Una pieza convertida arranca con la forma de sus medidas y las pierde.
- Se edita con Tab, se esculpe y acepta modificadores (Mirror, Subdivision, Array...). Cuenta cómo se ve con los modificadores puestos.
- Lo que baja de Z = 0 cava el piso.
- **Marcar bordes automático** elige los bordes que se grindean. A mano: Tab, elegir los bordes y marcarlos con uno de los tres botones (quedan en rojo, son los seams de Blender).
- Cada borde lleva lo que elijas: **Nada** (el borde tal cual), **Coping** (caño redondo) o **Metal** (ángulo de metal). Para cambiarlo, elegir el borde y apretar otro botón. Fuera de Tab, los botones cambian todos los marcados. Se ve en "Probar en el juego"; en Blender todos se ven rojos.
- Lo que lleva el borde no cambia cómo se patina: arriba de una transición curva se sale volando derecho para arriba y se vuelve a caer en la pared. Los demás son borde de cajón.
- Las curvas con pocas caras se sienten a los saltos: conviene una cara cada 20 a 30 cm.
- Más de 80° cuenta como pared.
- Una forma hueca o con arcos tiene que ser cerrada (con caras también abajo) para que se pueda pasar por el hueco. Una superficie suelta apoyada en el piso cuenta como maciza.
- Una misma pieza no puede cavar un pozo y tener un techo encima: separalas en dos.
- Con el material "SESH hormigon" sin tocar, el juego usa su propio cemento, del mismo tono que el piso. Si le cambiás el color, usa el tuyo.
- Se ve con el color o la textura de su material, igual que el decorado. El juego usa un color plano o una imagen por material: las mezclas, rampas y grupos de nodos se calculan solos, y lo que sale de un ruido queda en su color medio. El brillo, el relieve y la transparencia de los nodos no pasan.

## En el aire, enterradas y mezcladas

- Lo que ves es lo que hay: una pieza en el aire flota, se patina arriba y se pasa por debajo si queda **1 m libre o más**. Con menos, te frena.
- Con menos de 20 cm de aire abajo, el juego la toma como apoyada.
- Se pueden enterrar y superponer. Manda siempre la superficie de más arriba.
- Cajones, plataformas, escaleras, rampas, hubbas, paredes y columnas también pueden ir inclinadas.
- Un puente sobre un bowl sirve: se cruza por arriba y se patina por abajo.
- Lo que se apoya en algo que flota también flota.
- El **Inicio** arranca siempre en el piso, no arriba de una pieza.

## Qué hay que saber

- En las piezas comunes la física sale de sus medidas: si editás su malla con Tab, el juego no se entera. Para eso, convertila en malla libre. El **Bowl de curva** sí se edita con Tab.
- Dos bowls que se tocan se unen solos, con su hip y el coping cortado.
- **Radio** (quarters y bowls de pared curva): la transición es un arco de círculo de ese radio y el piso que ocupa sale solo. Más radio, más suave. El mínimo es 1,35 veces la altura, que arriba llega a unos 75°; con menos sería vert. En 0 no se usa y la curva sale de **Recorrido** o **Transición**, como antes.
- Todo gira en cualquier ángulo.
- La bajada de barandas y hubbas se da con **Alto** y **Alto final**.
- Quarters: **Borde** elige qué lleva arriba: Coping, Metal o Nada. Se grindea siempre, sin marcar nada.
- Barandas: **Forma** circular (con **Diámetro**) o cuadrada (con **Ancho del caño** y **Alto del caño**). La parte de arriba queda siempre a la misma altura. Las **Divisiones** son los palos que van al piso: salen solas del largo, o sin el tilde las ponés vos (0 = ninguna).
- Los bowls, bumps, pirámides y volcanes van siempre a nivel de piso (Z = 0). Para ponerlos en altura, convertilos en malla libre (la pirámide y el bowl de curva no se convierten).
- Todavía no hay: tubo, cradle, vert, piletones inclinados, ni luces de noche.

## Para desarrollo

- `sesh_parks/` es el add-on. El .zip se arma con `python3 build.py`, que también empaqueta el juego local (`game/`): hay que rearmarlo cuando cambia la física o el dibujo del juego.
- `test_sesh_parks.py` lo prueba sin ventana y regenera `scripts/fixtures/`. Después: `npx tsx scripts/park-file-check.mts` y `npx tsx scripts/park-air-check.mts`.
- `test_look.py` prueba los colores de los materiales (`look.py`) y el borde de los quarters.
- El juego lee el archivo con `lib/skate/maps/park-file.ts`. Las mallas libres son `lib/skate/free-mesh.ts`. Si cambia el piso en `world.ts` o `types.ts`, hay que cambiar igual `sesh_parks/shapes.py`: el check los compara.
- Para sumar un park al juego falta el selector de mapas: NPCs, misiones, retos, récords y online están atados a Villa Luro.
