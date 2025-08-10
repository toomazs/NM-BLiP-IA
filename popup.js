class GerenciadorPopup {
    constructor() {
      this.abaAtual = 'painel';
      this.configuracoes = {};

      this.iniciar();
    }

    async iniciar() {
      this.configurarOuvintesEventos();
      await this.carregarConfiguracoes();
      await this.atualizarPainel();
    }

    configurarOuvintesEventos() {
      // navegacao por abas
      document.querySelectorAll('.aba').forEach(aba => {
        aba.addEventListener('click', () => {
          this.trocarAba(aba.dataset.tab);
        });
      });

      // form de configuracao
      document.getElementById('provedorIA').addEventListener('change', (e) => {
        this.alternarCampoChaveApi(e.target.value);
      });

      document.getElementById('salvarConfiguracoes').addEventListener('click', () => {
        this.salvarConfiguracoes();
      });

      document.getElementById('resetarConfiguracoes').addEventListener('click', () => {
        this.resetarConfiguracoes();
      });

      // botoes painel
      document.getElementById('btnTestar').addEventListener('click', () => {
        this.testarExtensao();
      });

      document.getElementById('btnAtualizar').addEventListener('click', () => {
        this.atualizarPainel();
      });
    }

    trocarAba(nomeAba) {
        // atualizacoes
      document.querySelectorAll('.aba').forEach(aba => {
        aba.classList.remove('ativa');
      });
      document.querySelector(`[data-tab="${nomeAba}"]`).classList.add('ativa');

      document.querySelectorAll('.conteudo-aba').forEach(conteudo => {
        conteudo.classList.remove('ativo');
      });
      document.getElementById(nomeAba).classList.add('ativo');

      this.abaAtual = nomeAba;

      if (nomeAba === 'painel') {
        this.atualizarPainel();
      }
    }

    // carregar config
    async carregarConfiguracoes() {
      try {
        const resultado = await chrome.storage.sync.get([
          'provedorIA',
          'chaveApi',
          'sugestaoAutomatica',
          'atrasoSugestao',
          'maxSugestoes'
        ]);

        if (resultado.provedorIA) {
          document.getElementById('provedorIA').value = resultado.provedorIA;
          this.alternarCampoChaveApi(resultado.provedorIA);
        }

        if (resultado.chaveApi) {
          document.getElementById('chaveApi').value = resultado.chaveApi;
        }

        document.getElementById('sugestaoAutomatica').checked = resultado.sugestaoAutomatica !== false;
        document.getElementById('atrasoSugestao').value = resultado.atrasoSugestao || 1000;
        document.getElementById('maxSugestoes').value = resultado.maxSugestoes || 3;

        this.configuracoes = resultado;
      } catch (erro) {
        console.error('erro ao carregar configurações:', erro);
        this.mostrarAlerta('erro ao carregar configurações', 'aviso');
      }
    }

    // provedores IA
    alternarCampoChaveApi(provedor) {
      const grupoChaveApi = document.getElementById('grupoChaveApi');
      const deveMostrar = provedor === 'openai' || provedor === 'huggingface';

      grupoChaveApi.style.display = deveMostrar ? 'block' : 'none';

      if (deveMostrar) {
        const placeholder = provedor === 'openai' ? 'sk-...' : 'hf_...';
        document.getElementById('chaveApi').placeholder = placeholder;
      }
    }

    // salvar configs
    async salvarConfiguracoes() {
      try {
        const novasConfiguracoes = {
          provedorIA: document.getElementById('provedorIA').value,
          chaveApi: document.getElementById('chaveApi').value,
          sugestaoAutomatica: document.getElementById('sugestaoAutomatica').checked,
          atrasoSugestao: parseInt(document.getElementById('atrasoSugestao').value),
          maxSugestoes: parseInt(document.getElementById('maxSugestoes').value)
        };

        await chrome.storage.sync.set(novasConfiguracoes);
        this.configuracoes = novasConfiguracoes;

        this.mostrarAlerta('configurações salvas com sucesso!', 'sucesso');

      } catch (erro) {
        console.error('erro ao salvar configurações:', erro);
        this.mostrarAlerta('erro ao salvar configurações', 'aviso');
      }
    }

    // reset configs
    async resetarConfiguracoes() {
      try {
        const configuracoesPadrao = {
          provedorIA: 'template',
          chaveApi: '',
          sugestaoAutomatica: true,
          atrasoSugestao: 1000,
          maxSugestoes: 3
        };

        await chrome.storage.sync.set(configuracoesPadrao);
        await this.carregarConfiguracoes();

        this.mostrarAlerta('configurações restauradas!', 'sucesso');

      } catch (erro) {
        console.error('erro ao restaurar configurações:', erro);
        this.mostrarAlerta('erro ao restaurar configurações', 'aviso');
      }
    }

    // att de painel
    async atualizarPainel() {
      try {
        const abas = await chrome.tabs.query({ active: true, currentWindow: true });
        const abaAtual = abas[0];

        const indicadorStatus = document.getElementById('indicadorStatus');
        const textoStatus = document.getElementById('textoStatus');
        const detalhesStatus = document.getElementById('detalhesStatus');

        if (abaAtual && abaAtual.url && abaAtual.url.includes('n-multifibra.desk.blip.ai')) {
          indicadorStatus.classList.remove('inativo');
          textoStatus.textContent = 'Ativo';
          detalhesStatus.textContent = '✓ site compatível';
        } else {
          indicadorStatus.classList.add('inativo');
          textoStatus.textContent = 'Inativo';
          detalhesStatus.textContent = '⚠️ acesse o BLiP';
        }

        const estatisticas = await this.obterEstatisticasUso();
        document.getElementById('usoHoje').textContent = estatisticas.usoDiario || 0;
        document.getElementById('usoTotal').textContent = estatisticas.totalSugestoes || 0;

      } catch (erro) {
        console.error('erro ao atualizar painel:', erro);
        document.getElementById('textoStatus').textContent = 'erro';
        document.getElementById('detalhesStatus').textContent = 'falha ao carregar dados';
      }
    }

    async obterEstatisticasUso() {
      try {
        const resposta = await chrome.runtime.sendMessage({ acao: 'obterEstatisticasUso' });
        return resposta.sucesso ? resposta.estatisticas : {};
      } catch (erro) {
        console.error('erro ao obter estatísticas:', erro);
        return {};
      }
    }

    async testarExtensao() {
      this.mostrarAlerta('Funcionalidade de teste a ser implementada.', 'info');
    }

    mostrarAlerta(mensagem, tipo = 'sucesso') {
      const containerAlerta = document.body;
      const alertaExistente = containerAlerta.querySelector('.alerta-popup');
      if (alertaExistente) {
        alertaExistente.remove();
      }

      const alerta = document.createElement('div');
      alerta.className = `alerta alerta-${tipo} alerta-popup`;
      alerta.textContent = mensagem;
      alerta.style.cssText = `
        position: fixed;
        top: 10px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 9999;
        padding: 12px 20px;
        border-radius: 8px;
      `;

      containerAlerta.appendChild(alerta);

      setTimeout(() => {
        alerta.remove();
      }, 3000);
    }
  }

  // init
  document.addEventListener('DOMContentLoaded', () => {
    new GerenciadorPopup();
  });