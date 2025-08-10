class NMBlipIABackground {
    constructor() {
      this.configurarOuvintes();
      this.inicializarConfiguracoes();
    }

    configurarOuvintes() {
      // logs instalacao extensao
      chrome.runtime.onInstalled.addListener((detalhes) => {
        if (detalhes.reason === 'install') {
          console.log('NM Blip IA instalado!');
          this.mostrarNotificacaoBoasVindas();
        } else if (detalhes.reason === 'update') {
          console.log('NM Blip IA atualizado!');
        }
      });

      // lidar com mensagem
      chrome.runtime.onMessage.addListener((requisicao, remetente, enviarResposta) => {
        this.lidarComMensagem(requisicao, remetente, enviarResposta);
        return true; 
      });

      // lidar com mudancas de storage
      chrome.storage.onChanged.addListener((mudancas, area) => {
        this.lidarComMudancasArmazenamento(mudancas, area);
      });
    }

    async inicializarConfiguracoes() {
      try {
        const configuracoes = await chrome.storage.sync.get([
          'provedorIA',
          'chaveApi',
          'sugestaoAutomatica',
          'atrasoSugestao',
          'maxSugestoes'
        ]);

        // configs padrao (caso n tenha configs pelo user)
        const configuracoesPadrao = {
          provedorIA: 'template', 
          chaveApi: '',
          sugestaoAutomatica: true,
          atrasoSugestao: 1000, 
          maxSugestoes: 3
        };

        let precisaAtualizar = false;
        const novasConfiguracoes = {};

        for (const [chave, valorPadrao] of Object.entries(configuracoesPadrao)) {
          if (configuracoes[chave] === undefined) {
            novasConfiguracoes[chave] = valorPadrao;
            precisaAtualizar = true;
          }
        }

        if (precisaAtualizar) {
          await chrome.storage.sync.set(novasConfiguracoes);
          console.log('configurações iniciais salvas:', novasConfiguracoes);
        }
      } catch (erro) {
        console.error('erro ao inicializar configurações:', erro);
      }
    }

    async lidarComMensagem(requisicao, remetente, enviarResposta) {
      try {
        switch (requisicao.acao) {
          case 'gerarSugestoes':
            const sugestoes = await this.gerarSugestoes(requisicao.dados);
            enviarResposta({ sucesso: true, sugestoes });
            break;

          case 'salvarFeedback':
            await this.salvarFeedback(requisicao.dados);
            enviarResposta({ sucesso: true });
            break;

          case 'obterConfiguracoes':
            const configuracoes = await chrome.storage.sync.get();
            enviarResposta({ sucesso: true, configuracoes });
            break;

          case 'atualizarConfiguracoes':
            await chrome.storage.sync.set(requisicao.dados);
            enviarResposta({ sucesso: true });
            break;

          case 'obterEstatisticasUso':
            const estatisticas = await this.obterEstatisticasUso();
            enviarResposta({ sucesso: true, estatisticas });
            break;

          default:
            enviarResposta({ sucesso: false, erro: 'Ação não reconhecida' });
        }
      } catch (erro) {
        console.error('erro ao processar mensagem:', erro);
        enviarResposta({ sucesso: false, erro: erro.message });
      }
    }

    // gerar sugestoes
    async gerarSugestoes(contexto) {
      try {
        const configuracoes = await chrome.storage.sync.get(['provedorIA', 'chaveApi', 'maxSugestoes']);

        switch (configuracoes.provedorIA) {
          case 'openai':
            if (configuracoes.chaveApi) {
              return await this.chamarOpenAI(contexto, configuracoes);
            }
            // fallback para template caso n tenha api key
            return this.gerarSugestoesTemplate(contexto);

          case 'huggingface':
            return await this.chamarHuggingFace(contexto, configuracoes);

          case 'template':
          default:
            return this.gerarSugestoesTemplate(contexto);
        }
      } catch (erro) {
        console.error('erro ao gerar sugestões:', erro);
        return this.gerarSugestoesFallback(contexto);
      }
    }

    // openAI prompts
    async chamarOpenAI(contexto, configuracoes) {
      const prompt = this.construirPromptDoContexto(contexto);

      const resposta = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${configuracoes.chaveApi}`
        },
        body: JSON.stringify({
          model: 'gpt-3.5-turbo',
          messages: [
            {
              role: 'system',
              content: 'Você é um assistente especializado em atendimento ao cliente para uma empresa de telecomunicações/internet. Gere respostas profissionais, empáticas e úteis em português brasileiro. Seja conciso mas cordial.'
            },
            {
              role: 'user',
              content: prompt
            }
          ],
          max_tokens: 300,
          temperature: 0.7,
          n: configuracoes.maxSugestoes || 3
        })
      });

      const dados = await resposta.json();

      if (dados.choices) {
        return dados.choices.map(choice => choice.message.content.trim())
          .filter(sugestao => sugestao.length > 10);
      }

      throw new Error('Resposta inválida da OpenAI');
    }

    // huggingface prompts
    async chamarHuggingFace(contexto, configuracoes) {
      const prompt = this.construirPromptDoContexto(contexto);

      const resposta = await fetch('https://api-inference.huggingface.co/models/microsoft/DialoGPT-large', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${configuracoes.chaveApi || 'hf_demo'}`
        },
        body: JSON.stringify({
          inputs: prompt,
          parameters: {
            max_length: 100,
            num_return_sequences: configuracoes.maxSugestoes || 3,
            temperature: 0.7
          }
        })
      });

      const dados = await resposta.json();

      if (Array.isArray(dados)) {
        return dados.map(item => item.generated_text)
          .filter(sugestao => sugestao && sugestao.length > 10);
      }

      throw new Error('Resposta inválida do Hugging Face');
    }

    gerarSugestoesTemplate(contexto) {
      const mensagem = contexto.mensagemAtual?.toLowerCase() || '';
      const sugestoes = new Set(); 

      // possibilidades de msg do cliente
      const ehPergunta = mensagem.includes('?') || mensagem.match(/\b(como|quando|onde|por que|quanto|qual)\b/);
      const ehProblema = mensagem.match(/\b(problema|erro|defeito|não funciona|parou|caiu)\b/);
      const ehReclamacao = mensagem.match(/\b(reclamação|insatisfeito|ruim|péssimo)\b/);
      const ehAgradecimento = mensagem.match(/\b(obrigad|valeu|agradeç)\b/);
      const ehPreco = mensagem.match(/\b(preço|valor|quanto custa|plano|promoção)\b/);
      const ehInstalacao = mensagem.match(/\b(instalação|instalar|técnico|agendar)\b/);
      const ehSuporte = mensagem.match(/\b(suporte|ajuda|apoio|dúvida)\b/);

      // respostas pra cada contexto
      if (ehProblema) {
        sugestoes.add('Entendo sua preocupação. Vou verificar o que está acontecendo e resolver isso para você imediatamente.');
        sugestoes.add('Peço desculpas pelo inconveniente. Vou encaminhar sua questão para nossa equipe técnica agora mesmo.');
        sugestoes.add('Vou analisar seu caso com prioridade. Pode me informar mais detalhes sobre o problema?');
      }

      if (ehReclamacao) {
        sugestoes.add('Lamento muito pelo transtorno causado. Vou fazer o possível para resolver sua situação rapidamente.');
        sugestoes.add('Compreendo sua frustração e vou trabalhar para solucionar isso. Sua satisfação é nossa prioridade.');
        sugestoes.add('Peço sinceras desculpas. Vou escalar seu caso para que seja resolvido com a máxima urgência.');
      }

      if (ehAgradecimento) {
        sugestoes.add('Foi um prazer ajudar! Estamos sempre aqui quando precisar. 😊');
        sugestoes.add('De nada! Se surgir qualquer dúvida, não hesite em nos contatar.');
        sugestoes.add('Fico feliz em ter ajudado! Tenha um ótimo dia e conte sempre conosco.');
      }

      if (ehPreco) {
        sugestoes.add('Temos várias opções que podem se adequar ao seu perfil. Posso apresentar nossos planos?');
        sugestoes.add('Vou verificar as promoções vigentes e te envio as melhores opções em instantes.');
        sugestoes.add('Nossos planos são bem competitivos. Gostaria de receber uma proposta personalizada?');
      }

      if (ehInstalacao) {
        sugestoes.add('Vou verificar a disponibilidade dos nossos técnicos na sua região. Qual período prefere?');
        sugestoes.add('Posso agendar a instalação para você. Qual endereço e horário seria melhor?');
        sugestoes.add('Nossa equipe técnica pode ir até você. Vou consultar as datas disponíveis.');
      }

      if (ehSuporte || ehPergunta) {
        sugestoes.add('Claro! Vou te ajudar com isso. Pode me dar mais detalhes sobre sua dúvida?');
        sugestoes.add('Estou aqui para esclarecer suas dúvidas. Em que posso ajudar especificamente?');
        sugestoes.add('Vou verificar essa informação para você imediatamente e retorno já já.');
      }

      // caso nao bateu com as possibilidades, usa sugestoes genericas
      if (sugestoes.size === 0) {
        const sugestoesGenericas = [
          'Obrigado pelo contato! Como posso ajudar você hoje?',
          'Entendi! Vou verificar isso para você e retorno em breve.',
          'Claro! Vou providenciar essas informações agora mesmo.',
          'Estou à disposição para ajudar. Pode me dar mais detalhes?',
          'Vou analisar sua solicitação e te respondo rapidamente.',
          'Perfeito! Deixe comigo que vou resolver isso para você.'
        ];

        // por padrao , 3 sugestoes 
        const embaralhado = sugestoesGenericas.sort(() => 0.5 - Math.random());
        embaralhado.slice(0, 3).forEach(s => sugestoes.add(s));
      }

      return Array.from(sugestoes).slice(0, 3);
    }

    gerarSugestoesFallback(contexto) {
      return [
        'Obrigado pelo contato! Estou analisando sua mensagem.',
        'Entendi sua solicitação. Vou providenciar uma resposta adequada.',
        'Agradeço sua paciência. Vou verificar isso para você.'
      ];
    }

    construirPromptDoContexto(contexto) {
      let prompt = 'Contexto: Atendimento ao cliente de empresa de internet/telecom.\n\n';

      if (contexto.historicoConversa && contexto.historicoConversa.length > 0) {
        prompt += 'Histórico da conversa:\n';
        prompt += contexto.historicoConversa.slice(-5).join('\n') + '\n\n';
      }

      prompt += `Cliente digitou: "${contexto.mensagemAtual}"\n\n`;
      prompt += 'Gere 3 sugestões de resposta profissionais, empáticas e úteis para atendimento ao cliente:';

      return prompt;
    }

    // feedbacks
    async salvarFeedback(dadosFeedback) {
      try {
        const dadosExistentes = await chrome.storage.local.get(['feedback']) || {};
        const feedback = dadosExistentes.feedback || [];

        feedback.push({
          ...dadosFeedback,
          timestamp: new Date().toISOString(),
          id: Date.now()
        });

        // 500 feedbacks apenas
        if (feedback.length > 500) {
          feedback.splice(0, feedback.length - 500);
        }

        await chrome.storage.local.set({ feedback });
        console.log('feedback salvo:', dadosFeedback);
      } catch (erro) {
        console.error('erro ao salvar feedback:', erro);
      }
    }

    // stats
    async obterEstatisticasUso() {
      try {
        const dados = await chrome.storage.local.get(['usoSugestao', 'feedback']);
        const uso = dados.usoSugestao || [];
        const feedback = dados.feedback || [];

        const estatisticas = {
          totalSugestoes: uso.length,
          totalFeedback: feedback.length,
          usoDiario: this.calcularUsoDiario(uso),
          principaisSugestoes: this.obterPrincipaisSugestoes(uso),
          avaliacaoMedia: this.calcularAvaliacaoMedia(feedback)
        };

        return estatisticas;
      } catch (erro) {
        console.error('erro ao obter estatísticas:', erro);
        return {};
      }
    }

    calcularUsoDiario(uso) {
      const hoje = new Date().toDateString();
      return uso.filter(item =>
        new Date(item.timestamp).toDateString() === hoje
      ).length;
    }

    obterPrincipaisSugestoes(uso) {
      const contagens = {};
      uso.forEach(item => {
        contagens[item.sugestao] = (contagens[item.sugestao] || 0) + 1;
      });

      return Object.entries(contagens)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 5)
        .map(([sugestao, contagem]) => ({ sugestao, contagem }));
    }

    calcularAvaliacaoMedia(feedback) {
      if (feedback.length === 0) return 0;

      const avaliacoes = feedback
        .filter(f => f.avaliacao)
        .map(f => f.avaliacao);

      if (avaliacoes.length === 0) return 0;

      return avaliacoes.reduce((soma, avaliacao) => soma + avaliacao, 0) / avaliacoes.length;
    }

    mostrarNotificacaoBoasVindas() {
      chrome.notifications.create('bem-vindo', {
        type: 'basic',
        iconUrl: 'icons/icon48.png',
        title: 'NM Blip IA',
        message: 'extensão instalada com sucesso! Acesse o BLIP para começar a usar.'
      });
    }

    lidarComMudancasArmazenamento(mudancas, area) {
      console.log('mudanças no armazenamento:', mudancas, area);

      if (area === 'sync') {
        chrome.tabs.query({}, (abas) => {
          abas.forEach(aba => {
            chrome.tabs.sendMessage(aba.id, {
              acao: 'configuracoesAlteradas',
              mudancas: mudancas
            }).catch(() => {}); 
          });
        });
      }
    }
  }

  // init
  const fundoIA = new NMBlipIABackground();