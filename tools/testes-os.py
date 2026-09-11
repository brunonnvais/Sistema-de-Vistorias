"""
Bateria de testes das regras de OS (supabase/os.sql) no Supabase LOCAL.

Usa a API REST com o token de cada usuário de teste — do jeito que o app vai
usar, inclusive o reenvio da fila offline (upsert com merge-duplicates), que é
onde o PostgreSQL dispara a trigger BEFORE INSERT antes de detectar o conflito.

No fim apaga só as OS criadas pelo teste e devolve o contador de OS da VRI ao
maior número que continuar existindo (só no local).

Pré-requisito: Supabase local rodando e os usuários de teste os.gestor,
os.executor, os.semacesso (VRI) e os.serbom (Serbom) @teste.local criados.

Uso: PYTHONIOENCODING=utf-8 python tools/testes-os.py
"""
import json
import subprocess
import sys
import uuid
import urllib.error
import urllib.request

BASE = 'http://127.0.0.1:54321'
PK = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH'   # chave pública padrão do Supabase LOCAL
SENHA = 'Teste@OS2026'                                  # usuários existem só na cópia local
VRI = 'cc1eb5e3-94f6-43cc-84ac-65315451809f'
USUARIOS = {
    'gestor': 'os.gestor@teste.local',
    'executor': 'os.executor@teste.local',
    'semacesso': 'os.semacesso@teste.local',
    'serbom': 'os.serbom@teste.local',
}
UPSERT = 'resolution=merge-duplicates,return=representation'
REP = 'return=representation'

resultados = []


def ok(nome, condicao, detalhe=''):
    resultados.append((nome, bool(condicao)))
    marca = 'PASSOU' if condicao else 'FALHOU'
    print(f'{marca}  {nome}' + (f'\n        -> {detalhe}' if detalhe and not condicao else ''))


def http(metodo, caminho, token=None, corpo=None, prefer=None):
    cab = {'apikey': PK, 'Content-Type': 'application/json'}
    if token:
        cab['Authorization'] = 'Bearer ' + token
    if prefer:
        cab['Prefer'] = prefer
    dados = json.dumps(corpo).encode() if corpo is not None else None
    req = urllib.request.Request(BASE + caminho, method=metodo, headers=cab, data=dados)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            texto = resp.read().decode() or 'null'
            return resp.status, json.loads(texto)
    except urllib.error.HTTPError as e:
        texto = e.read().decode() or 'null'
        try:
            return e.code, json.loads(texto)
        except ValueError:
            return e.code, texto


def msg(d):
    return (d.get('message') or '') if isinstance(d, dict) else ''


def primeira(d):
    return d[0] if isinstance(d, list) and d else {}


def login(email):
    st, d = http('POST', '/auth/v1/token?grant_type=password', corpo={'email': email, 'password': SENHA})
    if st != 200:
        sys.exit(f'login falhou para {email}: {st} {d}')
    return d['access_token'], d['user']['id']


T, ID = {}, {}
for chave, email in USUARIOS.items():
    T[chave], ID[chave] = login(email)
os_criadas = []

try:
    print('=== permissões ===')
    matriz = {k: {a: http('POST', '/rest/v1/rpc/pode_os', T[k], {'acao': a})[1]
                  for a in ('abrir_os', 'executar_os', 'gerir_os')} for k in T}
    print('MATRIZ_SQL=' + json.dumps(matriz, sort_keys=True))
    esperado = {
        'gestor':    {'abrir_os': True,  'executar_os': True,  'gerir_os': True},
        'executor':  {'abrir_os': True,  'executar_os': True,  'gerir_os': False},
        'semacesso': {'abrir_os': False, 'executar_os': False, 'gerir_os': False},
        'serbom':    {'abrir_os': True,  'executar_os': True,  'gerir_os': False},
    }
    ok('permissões padrão no banco (admin gere; todos abrem e executam; explícito vence)', matriz == esperado, json.dumps(matriz))

    print('\n=== fase 1: abertura ===')
    os1 = str(uuid.uuid4())
    os_criadas.append(os1)
    malicioso = {'id': os1, 'empresa_id': VRI, 'imovel': 'RJM267', 'area_locada': 'Kitnet 6',
                 'endereco': 'Rua Teste, 1', 'aberta_em': '2026-09-11T09:00:00-03:00',
                 'prioridade': 'urgente', 'status': 'concluida', 'executor_id': ID['executor']}
    st, d = http('POST', '/rest/v1/ordens_servico', T['executor'], malicioso, UPSERT)
    l1 = primeira(d)
    num1 = l1.get('numero')
    ok('executor abre OS e recebe número do banco', st in (200, 201) and str(l1.get('codigo', '')).startswith('OS'), f'{st} {msg(d)}')
    ok('quem abre não classifica: prioridade, status e executor enviados são ignorados',
       l1.get('prioridade') is None and l1.get('status') == 'aberta' and l1.get('executor_id') is None,
       json.dumps({k: l1.get(k) for k in ('prioridade', 'status', 'executor_id')}))
    ok('aberta_por é quem está logado', l1.get('aberta_por') == ID['executor'])

    reenvio = {'id': os1, 'empresa_id': VRI, 'imovel': 'RJM267', 'area_locada': 'Kitnet 6',
               'endereco': 'Rua Teste, 1', 'aberta_em': '2026-09-11T09:00:00-03:00', 'observacoes': 'reenvio da fila'}
    st, d = http('POST', '/rest/v1/ordens_servico', T['executor'], reenvio, UPSERT)
    ok('reenvio da fila offline (upsert) mantém o mesmo número', st in (200, 201) and primeira(d).get('numero') == num1,
       f'{st} numero={primeira(d).get("numero")} esperado={num1} {msg(d)}')

    it1, it2 = str(uuid.uuid4()), str(uuid.uuid4())
    itens = [
        {'id': it1, 'os_id': os1, 'ordem': 1, 'ambiente': 'Cozinha', 'item': 'Vazamento sifão',
         'fotos_antes': [{'id': 'fa1', 'url': 'data:image/jpeg;base64,AAAA'}]},
        {'id': it2, 'os_id': os1, 'ordem': 2, 'ambiente': 'Telhado', 'item': 'Telha amassada', 'fotos_antes': []},
    ]
    st, d = http('POST', '/rest/v1/os_itens', T['executor'], itens, UPSERT)
    ok('executor inclui itens durante a abertura', st in (200, 201) and isinstance(d, list) and len(d) == 2, f'{st} {msg(d)}')
    st, d = http('POST', '/rest/v1/os_itens', T['executor'], itens, UPSERT)
    _, todos = http('GET', f'/rest/v1/os_itens?os_id=eq.{os1}&select=id', T['executor'])
    ok('reenvio dos itens não duplica', st in (200, 201) and isinstance(todos, list) and len(todos) == 2, f'{st} {msg(d)} total={todos}')

    st, d = http('PATCH', f'/rest/v1/ordens_servico?id=eq.{os1}', T['executor'], {'abertura_status': 'concluida'}, REP)
    ok('quem abriu conclui a abertura (data registrada)',
       st == 200 and primeira(d).get('abertura_status') == 'concluida' and primeira(d).get('abertura_concluida_em'), f'{st} {msg(d)}')
    st, d = http('PATCH', f'/rest/v1/ordens_servico?id=eq.{os1}', T['executor'], {'imovel': 'ALTERADO'}, REP)
    ok('abertura concluída não aceita edição de quem abriu', st >= 400 and 'abertura desta OS' in msg(d), f'{st} {msg(d)}')
    st, d = http('PATCH', f'/rest/v1/ordens_servico?id=eq.{os1}', T['executor'], {'prioridade': 'alta'}, REP)
    ok('não gestor não classifica', st >= 400 and 'Só o gestor' in msg(d), f'{st} {msg(d)}')

    print('\n=== isolamento ===')
    st, d = http('GET', f'/rest/v1/ordens_servico?id=eq.{os1}&select=id', T['semacesso'])
    ok('usuário sem permissão de OS não vê a OS', st == 200 and d == [], f'{st} {d}')
    st, d = http('POST', '/rest/v1/ordens_servico', T['semacesso'], {'id': str(uuid.uuid4()), 'empresa_id': VRI, 'imovel': 'X'}, UPSERT)
    ok('usuário sem permissão de OS não abre OS', st in (401, 403), f'{st} {msg(d)}')
    st, d = http('GET', '/rest/v1/ordens_servico?select=id', T['serbom'])
    ok('Serbom não vê OS da VRI', st == 200 and isinstance(d, list) and all(x['id'] != os1 for x in d), f'{st} {d}')
    st, d = http('POST', '/rest/v1/ordens_servico', T['serbom'], {'id': str(uuid.uuid4()), 'empresa_id': VRI, 'imovel': 'invasão'}, UPSERT)
    ok('Serbom não cria OS na VRI', st in (401, 403), f'{st} {msg(d)}')

    print('\n=== fase 2: gestão ===')
    classif = {'prioridade': 'alta', 'complexidade': 'media', 'especialidades': ['Encanador', 'Pedreiro'],
               'ferramentas': 'disponivel', 'insumos': 'nao_disponivel', 'mao_de_obra': 'disponivel',
               'responsabilidade': 'Proprietário', 'executor_id': ID['executor'],
               'previsao_inicio': '2026-09-14', 'previsao_termino': '2026-09-16'}
    st, d = http('PATCH', f'/rest/v1/ordens_servico?id=eq.{os1}', T['gestor'], classif, REP)
    ok('gestor classifica e atribui o executor',
       st == 200 and primeira(d).get('prioridade') == 'alta' and primeira(d).get('executor_id') == ID['executor'], f'{st} {msg(d)}')

    print('\n=== fase 3: execução ===')
    s1 = str(uuid.uuid4())
    sessao = {'id': s1, 'os_id': os1, 'fase': 'execucao', 'usuario_id': ID['executor'],
              'inicio': '2026-09-14T08:00:00-03:00', 'latitude': -22.9707, 'longitude': -46.9958}
    st, d = http('POST', '/rest/v1/os_sessoes', T['executor'], sessao, UPSERT)
    ok('executor atribuído abre sessão de execução', st in (200, 201), f'{st} {msg(d)}')
    _, d = http('GET', f'/rest/v1/ordens_servico?id=eq.{os1}&select=status,inicio_real', T['executor'])
    ok('primeira sessão coloca a OS em execução com início real', primeira(d).get('status') == 'em_execucao' and primeira(d).get('inicio_real'), json.dumps(d))
    st, d = http('POST', '/rest/v1/os_sessoes', T['executor'], sessao | {'fim': '2026-09-14T11:30:00-03:00'}, UPSERT)
    _, ses = http('GET', f'/rest/v1/os_sessoes?os_id=eq.{os1}&select=id,fim', T['executor'])
    ok('reenvio da sessão encerra sem duplicar', st in (200, 201) and isinstance(ses, list) and len(ses) == 1 and ses[0].get('fim'), f'{st} {msg(d)} {ses}')

    st, d = http('PATCH', f'/rest/v1/os_itens?id=eq.{it1}', T['executor'],
                 {'fotos_depois': [{'id': 'fd1', 'url': 'data:image/jpeg;base64,BBBB'}], 'nota_execucao': 'Sifão trocado', 'status_item': 'concluido'}, REP)
    ok('executor registra execução do item (fotos, nota, status)',
       st == 200 and primeira(d).get('status_item') == 'concluido' and primeira(d).get('status_por') == ID['executor'], f'{st} {msg(d)}')
    st, d = http('PATCH', f'/rest/v1/os_itens?id=eq.{it1}', T['executor'], {'item': 'descrição alterada'}, REP)
    ok('executor não altera a descrição do item', st >= 400 and 'executor só registra' in msg(d), f'{st} {msg(d)}')
    st, d = http('POST', '/rest/v1/os_sessoes', T['semacesso'],
                 {'id': str(uuid.uuid4()), 'os_id': os1, 'fase': 'execucao', 'usuario_id': ID['semacesso'], 'inicio': '2026-09-14T09:00:00-03:00'}, UPSERT)
    ok('quem não é o executor não registra sessão de execução', st >= 400, f'{st} {msg(d)}')
    st, d = http('PATCH', f'/rest/v1/os_itens?id=eq.{it2}', T['gestor'], {'status_item': 'nao_concluido'}, REP)
    ok('gestor corrige o status de um item', st == 200 and primeira(d).get('status_item') == 'nao_concluido', f'{st} {msg(d)}')

    print('\n=== fase 4: fechamento ===')
    st, d = http('PATCH', f'/rest/v1/ordens_servico?id=eq.{os1}', T['executor'], {'status': 'concluida'}, REP)
    ok('executor não fecha a OS', st >= 400 and 'Só o gestor' in msg(d), f'{st} {msg(d)}')
    st, d = http('PATCH', f'/rest/v1/ordens_servico?id=eq.{os1}', T['gestor'], {'status': 'concluida'}, REP)
    f = primeira(d)
    ok('gestor fecha: registra quem, quando e término real pela última sessão',
       st == 200 and f.get('fechada_por') == ID['gestor'] and f.get('fechada_em') and str(f.get('termino_real', '')).startswith('2026-09-14'),
       f'{st} {msg(d)} {json.dumps({k: f.get(k) for k in ("fechada_por", "fechada_em", "termino_real")})}')
    st, d = http('PATCH', f'/rest/v1/ordens_servico?id=eq.{os1}', T['gestor'], {'status': 'pendente'}, REP)
    ok('gestor reabre e o fechamento é limpo', st == 200 and primeira(d).get('fechada_em') is None and primeira(d).get('termino_real') is None, f'{st} {msg(d)}')
    _, h = http('GET', f'/rest/v1/os_historico?os_id=eq.{os1}&select=campo,de,para&order=id', T['gestor'])
    campos = [(x['campo'], x['de'], x['para']) for x in h] if isinstance(h, list) else []
    ok('histórico registra criação, abertura, executor, status e item',
       ('criada', None, 'manual') in campos and ('abertura', 'em_andamento', 'concluida') in campos
       and ('status', 'aberta', 'em_execucao') in campos and ('status', 'em_execucao', 'concluida') in campos
       and ('status', 'concluida', 'pendente') in campos and any(c[0] == 'executor' for c in campos)
       and any(c[0].startswith('item ') for c in campos), json.dumps(campos, ensure_ascii=False))

    print('\n=== numeração, cadastro e duplicidade ===')
    os2 = str(uuid.uuid4())
    os_criadas.append(os2)
    st, d = http('POST', '/rest/v1/ordens_servico', T['gestor'], {'id': os2, 'empresa_id': VRI, 'imovel': 'Teste 2'}, UPSERT)
    num2 = primeira(d).get('numero')
    ok('próxima OS recebe o número seguinte (recusas e reenvios não abrem buraco)', num1 is not None and num2 == num1 + 1, f'{num1} -> {num2}')

    _, esp = http('GET', '/rest/v1/os_especialidades?select=nome', T['executor'])
    ok('executor lê as 11 especialidades da VRI', isinstance(esp, list) and len(esp) == 11, f'{esp}')
    st, d = http('POST', '/rest/v1/os_especialidades', T['executor'], {'empresa_id': VRI, 'nome': 'Pintor (teste)'}, REP)
    ok('executor não cadastra especialidade', st in (401, 403), f'{st} {msg(d)}')
    st, d = http('POST', '/rest/v1/os_especialidades', T['gestor'], {'empresa_id': VRI, 'nome': 'Pintor (teste)'}, REP)
    ok('gestor cadastra especialidade', st in (200, 201), f'{st} {msg(d)}')
    _, esp = http('GET', '/rest/v1/os_especialidades?select=nome', T['serbom'])
    ok('Serbom não vê especialidades da VRI', esp == [], f'{esp}')

    base = {'os_id': os2, 'ambiente': 'Sala', 'item': 'Piso', 'fotos_antes': [],
            'origem_vistoria_id': 'xvistoria1', 'origem_item_id': 'xitem1', 'origem_foto_id': 'xfoto1'}
    st, d = http('POST', '/rest/v1/os_itens', T['gestor'], base | {'id': str(uuid.uuid4())}, UPSERT)
    st2, d2 = http('POST', '/rest/v1/os_itens', T['gestor'], base | {'id': str(uuid.uuid4())}, UPSERT)
    ok('a mesma não conformidade da vistoria não entra duas vezes', st in (200, 201) and st2 == 409, f'{st} {st2} {msg(d2)}')

    http('DELETE', f'/rest/v1/ordens_servico?id=eq.{os2}', T['executor'], None, REP)
    _, d = http('GET', f'/rest/v1/ordens_servico?id=eq.{os2}&select=id', T['gestor'])
    ok('executor não apaga OS', isinstance(d, list) and len(d) == 1, f'{d}')
    http('DELETE', f'/rest/v1/ordens_servico?id=eq.{os2}', T['gestor'], None, REP)
    _, d = http('GET', f'/rest/v1/ordens_servico?id=eq.{os2}&select=id', T['gestor'])
    _, di = http('GET', f'/rest/v1/os_itens?os_id=eq.{os2}&select=id', T['gestor'])
    ok('gestor apaga OS e os itens vão junto', d == [] and di == [], f'{d} {di}')
finally:
    ids = ', '.join("'" + x + "'" for x in os_criadas) or "'00000000-0000-0000-0000-000000000000'"
    limpeza = (f"delete from public.ordens_servico where id in ({ids}); "
               f"delete from public.os_especialidades where nome = 'Pintor (teste)'; "
               f"update public.os_numeracao set ultimo = coalesce((select max(numero) from public.ordens_servico "
               f"where empresa_id = '{VRI}'), 0) where empresa_id = '{VRI}'; "
               f"select 'restante: ' || (select count(*) from public.ordens_servico) || ' OS, contador VRI = ' "
               f"|| coalesce((select ultimo::text from public.os_numeracao where empresa_id = '{VRI}'), 'sem contador');")
    r = subprocess.run(['docker', 'run', '--rm', '--add-host=host.docker.internal:host-gateway', 'postgres:17',
                        'psql', 'postgresql://supabase_admin:postgres@host.docker.internal:54322/postgres', '-At', '-c', limpeza],
                       capture_output=True, text=True, encoding='utf-8')
    print('\n=== limpeza (só no local) ===')
    print('  ' + (r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr.strip()[-300:]))

falhas = [n for n, c in resultados if not c]
print(f'\nRESULTADO: {len(resultados) - len(falhas)}/{len(resultados)} passaram')
sys.exit(1 if falhas else 0)
