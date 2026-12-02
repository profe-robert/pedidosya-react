import { useEffect, useState } from 'react';
import './App.css';

const API_URL = 'http://localhost:8888/api/pedidos';

const ESTADOS_FLUJO = [
  { paso: 1, codigo: 'CREADO', label: 'Pedido Creado' },
  { paso: 2, codigo: 'PAGADO', label: 'Pago Confirmado' },
  { paso: 3, codigo: 'EN_COCINA', label: 'En Cocina' },
  { paso: 4, codigo: 'EN_REPARTO', label: 'En Reparto' },
  { paso: 5, codigo: 'ENTREGADO', label: 'Entregado' },
];

export default function App() {
  const [pedidos, setPedidos] = useState([]);
  const [seleccionadoId, setSeleccionadoId] = useState('PED-101');
  const [historial, setHistorial] = useState([]);
  const [enviandoRafaga, setEnviandoRafaga] = useState(false);

  const cargarDatos = async () => {
    try {
      const resPedidos = await fetch(API_URL);
      const dataPedidos = await resPedidos.json();
      setPedidos(dataPedidos);

      if (seleccionadoId) {
        const resHist = await fetch(`${API_URL}/${seleccionadoId}/historial`);
        const dataHist = await resHist.json();
        setHistorial(dataHist);
      }
    } catch (err) {
      console.error('Error conectando con Spring Boot:', err);
    }
  };

  useEffect(() => {
    cargarDatos();
    // Polling cada 1.5s para reflejar actualizaciones asíncronas cuando implementen Kafka
    const interval = setInterval(cargarDatos, 1500);
    return () => clearInterval(interval);
  }, [seleccionadoId]);

  const enviarEvento = async (pedidoId, estadoObj) => {
    await fetch(`${API_URL}/${pedidoId}/estado`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pedidoId,
        nuevoEstado: estadoObj.codigo,
        numeroPaso: estadoObj.paso,
      }),
    });
    cargarDatos();
  };

  /**
   * Dispara los pasos 2, 3, 4 y 5 en orden estricto desde el Frontend,
   * pero de forma concurrente (sin await entre ellos) para evidenciar
   * cómo el backend los procesa desordenados si no usa Kafka + Key.
   */
  const simularRafagaConcurrente = async () => {
    setEnviandoRafaga(true);
    await fetch(`${API_URL}/${seleccionadoId}/reiniciar`, { method: 'POST' });

    const pasosSiguientes = ESTADOS_FLUJO.slice(1); // PAGADO -> EN_COCINA -> EN_REPARTO -> ENTREGADO

    // Se disparan en orden secuencial, pero sin esperar respuesta (ráfaga HTTP)
    const promesas = pasosSiguientes.map((est) =>
      fetch(`${API_URL}/${seleccionadoId}/estado`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pedidoId: seleccionadoId,
          nuevoEstado: est.codigo,
          numeroPaso: est.paso,
        }),
      })
    );

    await Promise.all(promesas);
    setEnviandoRafaga(false);
    cargarDatos();
  };

  const reiniciarPedido = async () => {
    await fetch(`${API_URL}/${seleccionadoId}/reiniciar`, { method: 'POST' });
    cargarDatos();
  };

  const pedidoActivo = pedidos.find((p) => p.id === seleccionadoId);

  return (
    <div>
      <header className="navbar">
        <div className="brand">
          <span>PedidosYa</span>
          <span className="brand-badge">Live Tracker • Kafka Lab</span>
        </div>
        <div style={{ fontSize: '0.85rem' }}>
          Backend: <strong>localhost:8888</strong>
        </div>
      </header>

      <main className="container">
        {/* COLUMNA IZQUIERDA: Lista de pedidos */}
        <section className="panel">
          <div className="panel-title">
            <span>Órdenes Activas</span>
            <span style={{ fontSize: '0.8rem', color: '#666' }}>Selecciona un pedido</span>
          </div>

          {pedidos.map((p) => (
            <div
              key={p.id}
              className={`order-card ${p.id === seleccionadoId ? 'selected' : ''}`}
              onClick={() => setSeleccionadoId(p.id)}
            >
              <div className="order-header">
                <span className="order-id">{p.id} • {p.restaurante}</span>
                <span className={`status-pill ${p.flujoCorrupto ? 'corrupt' : 'valid'}`}>
                  {p.flujoCorrupto ? '⚠️ FLUJO CORRUPTO' : p.estadoActual}
                </span>
              </div>
              <div style={{ fontSize: '0.88rem', marginBottom: '4px' }}>{p.items}</div>
              <div style={{ fontSize: '0.8rem', color: '#666', display: 'flex', justifyContent: 'space-between' }}>
                <span>Cliente: {p.cliente}</span>
                <strong>${p.total?.toLocaleString('es-CL')}</strong>
              </div>
            </div>
          ))}
        </section>

        {/* COLUMNA DERECHA: Tracking en tiempo real y evidencia de flujo */}
        {pedidoActivo && (
          <section className="panel">
            <div className="panel-title">
              <span>Seguimiento: {pedidoActivo.id}</span>
              <button className="btn-reset" onClick={reiniciarPedido}>
                ↺ Reiniciar Pedido
              </button>
            </div>

            {pedidoActivo.flujoCorrupto && (
              <div className="alert-corrupt">
                <strong>¡Condición de carrera detectada!</strong> Los eventos de este pedido llegaron
                desordenados a la base de datos SQLite. Estado final registrado:{' '}
                <strong>{pedidoActivo.estadoActual}</strong> (Paso {pedidoActivo.secuenciaActual}).
              </div>
            )}

            {/* Stepper visual */}
            <div className="stepper">
              {ESTADOS_FLUJO.map((s) => {
                const esActual = pedidoActivo.secuenciaActual === s.paso;
                const completado = pedidoActivo.secuenciaActual >= s.paso;
                return (
                  <div
                    key={s.paso}
                    className={`step ${completado ? 'active' : ''} ${
                      esActual && pedidoActivo.flujoCorrupto ? 'corrupt' : ''
                    }`}
                  >
                    <div className="step-circle">{s.paso}</div>
                    <span>{s.label}</span>
                  </div>
                );
              })}
            </div>

            {/* Panel de Pruebas */}
            <div className="actions-box">
              <div style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '8px' }}>
                Simulador de Eventos (Productor)
              </div>
              <button
                className="btn-chaos"
                onClick={simularRafagaConcurrente}
                disabled={enviandoRafaga}
              >
                {enviandoRafaga
                  ? 'Disparando eventos concurrentes...'
                  : '⚡ Simular Ráfaga Rápida (Pasos 2 → 3 → 4 → 5)'}
              </button>

              <div className="btn-group">
                {ESTADOS_FLUJO.slice(1).map((est) => (
                  <button
                    key={est.paso}
                    className="btn-step"
                    onClick={() => enviarEvento(pedidoActivo.id, est)}
                  >
                    {est.paso}. {est.codigo}
                  </button>
                ))}
              </div>
            </div>

            {/* Evidencia gráfica del orden en que Spring procesó los mensajes */}
            <div className="panel-title" style={{ fontSize: '1rem', marginTop: '10px' }}>
              <span>Registro de Procesamiento en Spring Boot (SQLite)</span>
            </div>

            <table className="log-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Estado Recibido</th>
                  <th>Transición</th>
                  <th>Latencia</th>
                  <th>Diagnóstico</th>
                </tr>
              </thead>
              <tbody>
                {historial.length === 0 ? (
                  <tr>
                    <td colSpan="5" style={{ textAlign: 'center', color: '#888' }}>
                      Presiona "Simular Ráfaga Rápida" para observar el desorden de hilos.
                    </td>
                  </tr>
                ) : (
                  historial.map((h, index) => (
                    <tr key={h.id} className={h.fueraDeOrden ? 'row-error' : 'row-ok'}>
                      <td>{index + 1}</td>
                      <td>{h.estadoRecibido}</td>
                      <td>
                        Paso {h.ordenAnterior} → <strong>Paso {h.ordenEsperado}</strong>
                      </td>
                      <td>{h.latenciaSimuladaMs} ms</td>
                      <td>{h.fueraDeOrden ? '❌ FUERA DE ORDEN' : '✅ EN ORDEN'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        )}
      </main>
    </div>
  );
}