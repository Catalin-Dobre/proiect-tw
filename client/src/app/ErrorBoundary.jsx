import { Component } from 'react';

/**
 * Prinde erorile apărute la afișarea unei pagini, ca o greșeală dintr-o zonă să nu golească
 * toată aplicația: meniul rămâne, iar în locul paginii apare un mesaj. Se resetează la
 * schimbarea adresei (cadrul îi dă ca `key` adresa curentă).
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[pagină] eroare la afișare', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="app-panel" role="alert">
        <h1>A apărut o eroare în pagină</h1>
        <p>Pagina nu a putut fi afișată. Reîncarcă pagina sau mergi la altă secțiune din meniu.</p>
        <button type="button" onClick={() => window.location.reload()}>
          Reîncarcă pagina
        </button>
      </section>
    );
  }
}
