/**
 * Catálogo oficial de parâmetros extraídos do relatório "Operadoras" (Auttran / Cittati)
 * Operadora: SANTARITATURISMO (Santa Rita Turismo)
 * Data de extração do PDF: 11/11/2026 18:20 (Páginas 1/2 e 2/2)
 */
window.SRT_DATA = (function () {
  const STORAGE_KEY = 'srt_operadora_params_v1';

  const DEFAULT_PARAMS = [
    // Identificação & Segurança
    { codInt: 2, name: 'CITY_CODE', value: 'SANTARITATURISMO', description: 'Código da cidade', category: 'Identidade & Acesso', type: 'string' },
    { codInt: 10, name: 'CITY_NAME', value: 'SANTARITATURISMO', description: '', category: 'Identidade & Acesso', type: 'string' },
    { codInt: 119, name: 'ServerName', value: 'santaritaturismo.auttr', description: 'Hostname do servidor da operadora (santaritaturismo.auttran)', category: 'Identidade & Acesso', type: 'string' },
    { codInt: 93, name: 'admin_username', value: 'admin', description: '', category: 'Identidade & Acesso', type: 'string' },
    { codInt: 94, name: 'admin_password', value: 'c89ed94cb8c3f65acd28d147e9be63468c8255ea', description: 'Hash SHA-1 da senha administrativa (exibido truncado na coluna Valor do PDF como c89ed94cb8c3f65acd28d1)', category: 'Identidade & Acesso', type: 'secret' },
    { codInt: 23, name: 'DIAFISCAL_STARTS_AT', value: '00:00:00', description: 'inicio da hora fiscal em HH:MM:SS', category: 'Identidade & Acesso', type: 'time' },
    { codInt: 97, name: 'FRETADO_MODE', value: '1', description: 'Habilita modo de operação Fretado', category: 'Identidade & Acesso', type: 'boolean' },
    { codInt: 90, name: 'URL_UMOE', value: 'http://pimsmobile.umoe', description: 'Endpoint de integração UMOE / PIMS Mobile', category: 'Identidade & Acesso', type: 'string' },
    { codInt: 89, name: 'NEW_CDF_MENU', value: '{"root":[{"text":"Relat\\u00f3rio de consumo do2556285","parentId":"root"}]}', description: 'Estrutura JSON de menu customizado do CDF', category: 'Identidade & Acesso', type: 'json' },
    { codInt: 116, name: 'MODO_UNIMAR', value: '0', description: '', category: 'Identidade & Acesso', type: 'boolean' },
    { codInt: 114, name: 'MODO_UNIMAR_OWNER_AVULSA', value: '0', description: '', category: 'Identidade & Acesso', type: 'boolean' },
    { codInt: 115, name: 'VACARIA_MODE', value: '0', description: '', category: 'Identidade & Acesso', type: 'boolean' },
    { codInt: 118, name: 'VALE_PRONTIDAO', value: '0', description: '', category: 'Identidade & Acesso', type: 'boolean' },

    // Mapa & AVL
    { codInt: 17, name: 'MAP_CENTER_LATITUDE', value: '-23.487783', description: 'centro do mapa', category: 'Mapa & AVL', type: 'number', unit: '°' },
    { codInt: 18, name: 'MAP_CENTER_LONGITUDE', value: '-46.5010196', description: 'centro do mapa', category: 'Mapa & AVL', type: 'number', unit: '°' },
    { codInt: 19, name: 'MAP_INITIAL_ZOOMLEVEL', value: '15', description: 'Nível inicial de zoom do mapa', category: 'Mapa & AVL', type: 'number', unit: 'zoom' },
    { codInt: 68, name: 'GPRSSERVER_MAPDELAY', value: '30', description: 'delay bufferizado do mapa em segundos (saulo-buffer)', category: 'Mapa & AVL', type: 'number', unit: 's' },
    { codInt: 99, name: 'AVLCONFIG_REAL_SERVER_IP', value: '52.87.114.116', description: 'IP real do servidor AVL', category: 'Mapa & AVL', type: 'string' },
    { codInt: 103, name: 'AVLCONFIG_ANGULO', value: '45', description: 'Ângulo mínimo de mudança de direção para transmissão AVL', category: 'Mapa & AVL', type: 'number', unit: '°' },
    { codInt: 102, name: 'AVLCONFIG_METROS', value: '80', description: 'Distância mínima percorrida para envio de posição AVL', category: 'Mapa & AVL', type: 'number', unit: 'm' },
    { codInt: 100, name: 'AVLCONFIG_TEMPO_IGN_ON', value: '120', description: 'Intervalo de envio AVL com ignição ligada', category: 'Mapa & AVL', type: 'number', unit: 's' },
    { codInt: 101, name: 'AVLCONFIG_TEMPO_IGN_OFF', value: '900', description: 'Intervalo de envio AVL com ignição desligada', category: 'Mapa & AVL', type: 'number', unit: 's' },
    { codInt: 113, name: 'ENVIA_TODOS_MOTORISTAS_PARA_AVL', value: '0', description: '', category: 'Mapa & AVL', type: 'boolean' },
    { codInt: 75, name: 'VELOCIDADE_MAXIMA', value: '92', description: 'Limite máximo de velocidade permitido para a frota', category: 'Mapa & AVL', type: 'number', unit: 'km/h' },
    { codInt: 109, name: 'PPSERVER_MINSEC_TO_SPEED_EVENT', value: '8', description: 'Tempo mínimo em segundos acima do limite para gerar evento de velocidade', category: 'Mapa & AVL', type: 'number', unit: 's' },
    { codInt: 104, name: 'SENSOR_PORTA', value: '(0,6,12)', description: 'suntech inputs:bit 0 = ignicao bit 1,2,3 = com),para sensor atual: (0,6,12)', category: 'Mapa & AVL', type: 'string' },

    // Frota, Operacional & Metas / CDF
    { codInt: 111, name: 'CARROSCONTRATADOS_LIMITE', value: '34', description: 'Limite contratual de carros em operação', category: 'Frota & Metas', type: 'number', unit: 'veíc.' },
    { codInt: 112, name: 'CARROSCONTRATADOS_TOLERANCIA', value: '3', description: 'Tolerância adicional sobre carros contratados', category: 'Frota & Metas', type: 'number', unit: 'veíc.' },
    { codInt: 48, name: 'FROTA_PARA_ESCALA_VAGO', value: '9999', description: 'Código de veículo atribuído para escala vaga', category: 'Frota & Metas', type: 'number' },
    { codInt: 54, name: 'CDF_CUMPREMETA_DEFAULT_ADIANTMAXIMO', value: '1', description: 'para o cumpremeta.php, define os valores defau gerar relatorio por exemplo.', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 77, name: 'CDF_CUMPREMETA_DEFAULT_ADIANTMAXIMO_RELAXED', value: '', description: '', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 53, name: 'CDF_CUMPREMETA_DEFAULT_ATRASOMAXIMO', value: '5', description: 'para o cumpremeta.php, define os valores defau gerar relatorio por exemplo.', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 76, name: 'CDF_CUMPREMETA_DEFAULT_ATRASOMAXIMO_RELAXED', value: '', description: 'jundiai. atraso e adiantamenteo relaxado, nas circulares (bairro -> terminal)', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 56, name: 'CDF_CUMPREMETA_DEFAULT_IGNORA_CERCA', value: '0', description: '', category: 'Frota & Metas', type: 'boolean' },
    { codInt: 57, name: 'CDF_CUMPREMETA_DEFAULT_IGNORA_GARAGEM', value: '1', description: '', category: 'Frota & Metas', type: 'boolean' },
    { codInt: 55, name: 'CDF_CUMPREMETA_DEFAULT_IGNORA_HORACHEGADA', value: '0', description: '', category: 'Frota & Metas', type: 'boolean' },
    { codInt: 46, name: 'METAS_TOLERANCIA_ADIANTAMENTO', value: '25', description: 'minutos', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 47, name: 'METAS_TOLERANCIA_ATRASO', value: '30', description: 'minutos', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 45, name: 'METAS_MINIMUM_SECONDS_FOR_GAP', value: '180', description: 'Segundos mínimos para considerar lacuna (gap)', category: 'Frota & Metas', type: 'number', unit: 's' },
    { codInt: 36, name: 'METAS_GRANULARITY', value: '15', description: 'Granularidade de processamento do metasdaemon', category: 'Frota & Metas', type: 'number', unit: 's' },
    { codInt: 50, name: 'METAS_IGNORAR_PONTOS', value: '', description: 'ignorar a lista de pontos para o cumprimento dnão esteja totalmente em uso.', category: 'Frota & Metas', type: 'string' },
    { codInt: 25, name: 'METAS_GERAR_CASO_NAO_EXISTA', value: '1', description: '', category: 'Frota & Metas', type: 'boolean' },
    { codInt: 27, name: 'METAS_SOBRESCREVER', value: '0', description: 'mesmo se houver meta para o dia fiscal, sobrescrever', category: 'Frota & Metas', type: 'boolean' },
    { codInt: 28, name: 'METAS_ENCERRAR_PENDENTES_COMO_INCERTAS', value: '0', description: '', category: 'Frota & Metas', type: 'boolean' },
    { codInt: 58, name: 'METAS_AUTOJUSTIFICAR_ULTIMA_VIAGEM', value: '1', description: 'no fechamento da meta do dia anterior, marcar (editado=0) e (justificado=0)', category: 'Frota & Metas', type: 'boolean' },
    { codInt: 52, name: 'MEDIASPROC_EFETUAR_AO_INICIAR_DAEMON', value: '1', description: 'efetuar calculo de medias (que é feito normalming) ao iniciar o metasdaemon', category: 'Frota & Metas', type: 'boolean' },
    { codInt: 107, name: 'OPERACIONAL_TEMPO_LONGEDOINICIO', value: '15', description: 'tempo em minutos para comecar a verificar se o carro esta longe do ponto inicial', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 108, name: 'OPERACIONAL_TEMPO_LONGEDOINICIO_REPEAT', value: '5', description: 'tempo em minutos para comecar a verificar se onge do ponto inicial -repeat', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 105, name: 'OPERACIONAL_TEMPO_SEM_ALOCACAO', value: '120', description: 'tempo em minutos para comecar a checar se carr foram alocados em uma viagem', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 106, name: 'OPERACIONAL_TEMPO_SEM_ALOCACAO_REPEAT', value: '10', description: 'tempo em minutos para renmandar evento', category: 'Frota & Metas', type: 'number', unit: 'min' },
    { codInt: 91, name: 'OPERADORA_BACKUP', value: '0', description: '', category: 'Frota & Metas', type: 'boolean' },
    { codInt: 92, name: 'OPERADORA_BACKUP_MINUTOS', value: '15', description: '', category: 'Frota & Metas', type: 'number', unit: 'min' },

    // Servidor GPRS, TCP & Daemons
    { codInt: 6, name: 'GPRSSERVER_TCP_PORT', value: '3329', description: 'Porta TCP usadao para receber dados dos terminais. EX: UBE = 3333', category: 'GPRS & Daemons', type: 'number', unit: 'TCP' },
    { codInt: 120, name: 'CDF_GPRS_PORT', value: '3493', description: 'Porta TCP do serviço CDF GPRS', category: 'GPRS & Daemons', type: 'number', unit: 'TCP' },
    { codInt: 121, name: 'SUNTECH_TCP_PORT', value: '9999', description: 'Porta TCP dedicada a rastreadores Suntech', category: 'GPRS & Daemons', type: 'number', unit: 'TCP' },
    { codInt: 8, name: 'GPRSSERVER_MAX_CLIENTS', value: '500', description: 'Número máxmimo de conexões simultâneas (clientis) EX: UBE pode ser 150', category: 'GPRS & Daemons', type: 'number', unit: 'conexões' },
    { codInt: 20, name: 'GPRSSERVER_MAX_SIMULTANEOUS_UPLOADS', value: '20', description: '', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 9, name: 'GPRSSERVER_DEBUG_LEVEL', value: '4', description: '0=quiet,fatal 1=errors, 2=warning, 3=notice, 4=debug verbose', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 117, name: 'GPRSSERVER_CDFREAL_FREQUENCY', value: '5', description: '', category: 'GPRS & Daemons', type: 'number', unit: 's' },
    { codInt: 95, name: 'GPRSSERVER_IDENTIFY_TIMEOUT', value: '30', description: '', category: 'GPRS & Daemons', type: 'number', unit: 's' },
    { codInt: 5, name: 'GPRSSERVER_SERVER_INACTIVITY_TIMEOUT', value: '900', description: 'Tempo em segundos de inatividade do terminal pbada por timeout (CUIDADO!!!)', category: 'GPRS & Daemons', type: 'number', unit: 's' },
    { codInt: 69, name: 'GPRSSERVER_SERVER_INACTIVITY_TIMEOUT_PAINEL', value: '150', description: 'em segundos', category: 'GPRS & Daemons', type: 'number', unit: 's' },
    { codInt: 4, name: 'GPRSSERVER_SERVER_KEEPALIVE_FREQUENCY', value: '15', description: 'Tempo em segundos que o servidor envia um keepe não será enviado keep-alive', category: 'GPRS & Daemons', type: 'number', unit: 's' },
    { codInt: 15, name: 'GPRSSERVER_SERVER_KILLCMD_TIMEOUT', value: '80', description: 'Tempo em segundos que uma linha completa de co o comando não será cancelado', category: 'GPRS & Daemons', type: 'number', unit: 's' },
    { codInt: 98, name: 'GPRSSERVER_SERVER_DELAYEDACK_AGE', value: '600', description: '10 minutos no maximo para flush de acks', category: 'GPRS & Daemons', type: 'number', unit: 's' },
    { codInt: 70, name: 'GPRSSERVER_SERVER_DELAYEDACKLEN', value: '10', description: 'quantidade de bytes no buffer de acks até que SSERVER_SERVER_DELAYEDACK_AGE', category: 'GPRS & Daemons', type: 'number', unit: 'bytes' },
    { codInt: 11, name: 'GPRSSERVER_TRIGGER_GRANULARITY', value: '5', description: 'intervalo de tempo em segundos para checar a tgers (para reload de tabelas)', category: 'GPRS & Daemons', type: 'number', unit: 's' },
    { codInt: 22, name: 'MINUTEUPDATE_ESCALAS_TRIGGER_ID', value: '1', description: 'Trigger ID para atualização de escalas', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 21, name: 'MINUTEUPDATE_ESCALAS_GRANULARITY', value: '5', description: '', category: 'GPRS & Daemons', type: 'number', unit: 'min' },
    { codInt: 35, name: 'METAS_TRIGGER_ID', value: '2', description: 'Trigger ID do metasdaemon', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 12, name: 'GPRSSERVER_TRIGGER_ID_VEICULOS', value: '3', description: '', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 13, name: 'GPRSSERVER_TRIGGER_ID_PONTOS', value: '4', description: '', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 14, name: 'GPRSSERVER_TRIGGER_ID_MENSAGENS', value: '5', description: 'qdo houver necessidade de envio de mensagens para algum aparelho', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 16, name: 'GPRSSERVER_TRIGGER_ID_FIRMWARE', value: '6', description: 'para novo firmware', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 66, name: 'PEOPLEDAEMON_TRIGGER_ID', value: '7', description: '', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 51, name: 'PEOPLEDAEMON_TRIGGER_GRANULARITY', value: '60', description: 'tempo em segundos para checar o trigger de mud(pode ser um tempo grande...)', category: 'GPRS & Daemons', type: 'number', unit: 's' },
    { codInt: 65, name: 'METAS_RESTART_TRIGGER_ID', value: '8', description: '', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 79, name: 'METASDAEMON_AUTORESTART_MINUTEUPDATE', value: '5', description: '', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 82, name: 'METASDAEMON_AUTORESTART_MOSCADAEMON', value: '0', description: '', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 78, name: 'METASDAEMON_AUTORESTART_NEWSERVER', value: '5', description: '', category: 'GPRS & Daemons', type: 'number' },
    { codInt: 80, name: 'METASDAEMON_AUTORESTART_PEOPLEDAEMON', value: '0', description: '', category: 'GPRS & Daemons', type: 'number' },

    // Housekeeping & Retenção
    { codInt: 24, name: 'HOUSEKEEPING_STARTS_AT', value: '00:01:00', description: 'Horário de execução da rotina diária de limpeza', category: 'Housekeeping', type: 'time' },
    { codInt: 33, name: 'HOUSEKEEPING_BACKUP_DIARIO_ENABLED', value: '1', description: '', category: 'Housekeeping', type: 'boolean' },
    { codInt: 37, name: 'HOUSEKEEPING_BACKUP_DIARIO_SOBRESCREVER', value: '0', description: '', category: 'Housekeeping', type: 'boolean' },
    { codInt: 38, name: 'HOUSEKEEPING_EFETUAR_AO_INICIAR_DAEMON', value: '0', description: '', category: 'Housekeeping', type: 'boolean' },
    { codInt: 44, name: 'HOUSEKEEPING_BYPASSA_STATUS_DO_SISTEMA', value: '1', description: 'bypassa aviso de status que seja != 1 , no database "cdf"', category: 'Housekeeping', type: 'boolean' },
    { codInt: 43, name: 'HOUSEKEEPING_OPTIMIZETABLES_ON', value: '0', description: 'dia da semana para executar comandos de optimivalor negativo = nao executar', category: 'Housekeeping', type: 'number' },
    { codInt: 40, name: 'HOUSEKEEPING_ACTIVITYLOG_MANTER_DIAS', value: '30', description: '', category: 'Housekeeping', type: 'number', unit: 'dias' },
    { codInt: 41, name: 'HOUSEKEEPING_BROADCASTLOG_MANTER_DIAS', value: '30', description: '', category: 'Housekeeping', type: 'number', unit: 'dias' },
    { codInt: 42, name: 'HOUSEKEEPING_CHAT_MANTER_DIAS', value: '-60', description: 'Valores negativos indicam que não se deve gravao ser simplesmente deletadas', category: 'Housekeeping', type: 'number', unit: 'dias' },
    { codInt: 31, name: 'HOUSEKEEPING_META_MANTER_DIAS', value: '15', description: '', category: 'Housekeeping', type: 'number', unit: 'dias' },
    { codInt: 32, name: 'HOUSEKEEPING_PASSAGENS_MANTER_DIAS', value: '-30', description: '', category: 'Housekeeping', type: 'number', unit: 'dias' },
    { codInt: 29, name: 'HOUSEKEEPING_PLAYBACK_MANTER_DIAS', value: '15', description: '', category: 'Housekeeping', type: 'number', unit: 'dias' },
    { codInt: 39, name: 'HOUSEKEEPING_REALOCACOES_MANTER_DIAS', value: '30', description: '', category: 'Housekeeping', type: 'number', unit: 'dias' },
    { codInt: 67, name: 'HOUSEKEEPING_TEMPOS_MANTER_DIAS', value: '-30', description: '', category: 'Housekeeping', type: 'number', unit: 'dias' },
    { codInt: 30, name: 'HOUSEKEEPING_VLOG_MANTER_DIAS', value: '30', description: '', category: 'Housekeeping', type: 'number', unit: 'dias' },

    // Chaves Google Maps
    { codInt: 59, name: 'GOOGLEMAPS_KEY', value: 'ABQIAAAAYiDgKGH4JZOQiF', description: 'ABQIAAAAHvqGa34mXyc-dAA29naHrBRSynu7joO_kcC6TRRRRwS5_hchQfltaGjfKRtSk0Da1BA', category: 'Chaves Google Maps', type: 'secret' },
    { codInt: 60, name: 'GOOGLEMAPS_KEY_187.17.74.60', value: 'ABQIAAAAzSwNo8fUtehop2', description: '', category: 'Chaves Google Maps', type: 'secret' },
    { codInt: 62, name: 'GOOGLEMAPS_KEY_200.161.151.56', value: 'ABQIAAAAYiDgKGH4JZOQiF', description: '', category: 'Chaves Google Maps', type: 'secret' },
    { codInt: 61, name: 'GOOGLEMAPS_KEY_cdf.auttran.com', value: 'ABQIAAAAHvqGa34mXyc-dA', description: '', category: 'Chaves Google Maps', type: 'secret' },
    { codInt: 64, name: 'GOOGLEMAPS_KEY_cdf.auttran.com.br', value: 'ABQIAAAAJARMyfcBHM_5dB', description: '', category: 'Chaves Google Maps', type: 'secret' },
    { codInt: 63, name: 'GOOGLEMAPS_KEY_cdf.sider.org', value: 'ABQIAAAAJARMyfcBHM_5dB', description: '', category: 'Chaves Google Maps', type: 'secret' },
    { codInt: 72, name: 'GOOGLEMAPS_KEY_cdf2.auttran.com', value: 'ABQIAAAAHvqGa34mXyc-dA', description: '', category: 'Chaves Google Maps', type: 'secret' },
    { codInt: 74, name: 'GOOGLEMAPS_KEY_s2.auttran.com', value: 'ABQIAAAAHvqGa34mXyc-dA', description: '', category: 'Chaves Google Maps', type: 'secret' },
    { codInt: 73, name: 'GOOGLEMAPS_KEY_s3.auttran.com', value: 'ABQIAAAAHvqGa34mXyc-dA', description: '', category: 'Chaves Google Maps', type: 'secret' },
    { codInt: 71, name: 'GOOGLEMAPS_KEY_speedy.auttran.com', value: 'ABQIAAAAHvqGa34mXyc-dA', description: '', category: 'Chaves Google Maps', type: 'secret' }
  ];

  function loadParams() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const overrides = JSON.parse(saved);
        return DEFAULT_PARAMS.map((p) =>
          Object.prototype.hasOwnProperty.call(overrides, p.name)
            ? { ...p, value: String(overrides[p.name]) }
            : { ...p }
        );
      }
    } catch (e) {
      console.warn('Falha ao ler localStorage:', e);
    }
    return DEFAULT_PARAMS.map((p) => ({ ...p }));
  }

  let currentParams = loadParams();

  function saveOverrides() {
    try {
      const overrides = {};
      currentParams.forEach((p, idx) => {
        if (p.value !== DEFAULT_PARAMS[idx].value) {
          overrides[p.name] = p.value;
        }
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
    } catch (e) {
      console.warn('Falha ao salvar localStorage:', e);
    }
  }

  function getAll() {
    return currentParams;
  }

  function getDefaults() {
    return DEFAULT_PARAMS;
  }

  function get(name) {
    const found = currentParams.find((p) => p.name === name);
    return found ? found.value : '';
  }

  function getNum(name, fallback = 0) {
    const raw = get(name);
    const num = Number(raw);
    return Number.isFinite(num) && raw !== '' ? num : fallback;
  }

  function isModified(name) {
    const def = DEFAULT_PARAMS.find((p) => p.name === name);
    const cur = currentParams.find((p) => p.name === name);
    return def && cur && def.value !== cur.value;
  }

  function set(name, newValue) {
    const item = currentParams.find((p) => p.name === name);
    if (!item) return false;
    item.value = String(newValue);
    saveOverrides();
    window.dispatchEvent(new CustomEvent('srt:params-changed', { detail: { name, value: item.value } }));
    return true;
  }

  function resetAll() {
    currentParams = DEFAULT_PARAMS.map((p) => ({ ...p }));
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) { }
    window.dispatchEvent(new CustomEvent('srt:params-changed', { detail: { reset: true } }));
  }

  function exportJSON() {
    const obj = {
      operadora: get('CITY_CODE'),
      serverName: get('ServerName'),
      exportedAt: new Date().toISOString(),
      totalParameters: currentParams.length,
      parameters: currentParams
    };
    return JSON.stringify(obj, null, 2);
  }

  function exportCSV() {
    const header = 'Cod.Int;Nome;Valor;Categoria;Descricao';
    const rows = currentParams.map((p) => {
      const esc = (v) => `"${String(v || '').replace(/"/g, '""')}"`;
      return [p.codInt, esc(p.name), esc(p.value), esc(p.category), esc(p.description)].join(';');
    });
    return [header, ...rows].join('\n');
  }

  function exportSQL() {
    const lines = [
      '-- Script SQL de configuração da Operadora ' + get('CITY_CODE'),
      '-- Gerado pelo Sistema Web SRT OpsMap',
      'START TRANSACTION;'
    ];
    currentParams.forEach((p) => {
      const val = String(p.value || '').replace(/'/g, "''");
      const name = String(p.name).replace(/'/g, "''");
      lines.push(`UPDATE operadora_config SET valor = '${val}' WHERE cod_int = ${p.codInt} AND nome = '${name}';`);
    });
    lines.push('COMMIT;');
    return lines.join('\n');
  }

  return {
    getAll,
    getDefaults,
    get,
    getNum,
    isModified,
    set,
    resetAll,
    exportJSON,
    exportCSV,
    exportSQL
  };
})();

