// Importando as bibliotecas que precisa
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bodyParser = require('body-parser');
const cors = require('cors'); // Precisa disso pro html falar com o servidor

const app = express();
const port = 3000; // Porta do servidor

// Configurando pra aceitar JSON e aceitar conexao do front
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Conecta no banco de dados (se não existir ele cria o arquivo)
const db = new sqlite3.Database('./meu_estoque.db', (err) => {
    if (err) {
        console.error('Deu erro ao abrir o banco:', err.message);
    } else {
        console.log('Conectado no banco SQLite com sucesso!');
    }
});

// Cria a tabela se não existir (fiz direto aqui pra garantir)
db.serialize(() => {
    // Tabela de produtos
    db.run(`CREATE TABLE IF NOT EXISTS produtos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome_produto TEXT,
        qtd_estoque INTEGER,
        valor_unitario REAL
    )`);

    // Tabela de movimentações
    db.run(`CREATE TABLE IF NOT EXISTS movimentacoes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        id_produto INTEGER,
        tipo TEXT,
        quantidade INTEGER,
        data TEXT,
        FOREIGN KEY(id_produto) REFERENCES produtos(id)
    )`);
});

// ROTA: Pegar todos os produtos
app.get('/listar-produtos', (req, res) => {
    console.log('Alguem pediu a lista de produtos'); // Log pra debug
    
    let sql = "SELECT * FROM produtos";
    
    db.all(sql, [], (err, rows) => {
        if (err) {
            console.log('Erro no select');
            res.status(400).json({ "error": err.message });
            return;
        }
        // Retorna os dados
        res.json({
            "message": "success",
            "data": rows
        });
        console.log('Retornou ' + rows.length + ' produtos');
    });
});

// ROTA: Cadastrar produto novo
app.post('/criar-produto', (req, res) => {
    console.log('Tentando criar produto:', req.body);

    var nome = req.body.nome;
    var qtd = req.body.quantidade;
    var preco = req.body.valor;

    // Validacao manual (repeti código mas é mais garantido)
    if (nome == "" || nome == null) {
        console.log('Nome veio vazio');
        res.status(400).send("Nome obrigatorio");
        return;
    }
    if (qtd == null || qtd < 0) {
        console.log('Quantidade errada');
        res.status(400).send("Quantidade invalida");
        return;
    }

    // Insert direto
    var sql_inserir = "INSERT INTO produtos (nome_produto, qtd_estoque, valor_unitario) VALUES (?,?,?)";
    var params = [nome, qtd, preco];

    db.run(sql_inserir, params, function (err, result) {
        if (err) {
            console.log('Deu ruim no insert: ' + err);
            res.status(400).json({ "error": err.message });
            return;
        }
        console.log('Salvou o produto ID: ' + this.lastID);
        res.json({
            "message": "success",
            "data": req.body,
            "id": this.lastID
        });
    });
});

// ROTA: Adicionar Estoque (Entrada)
app.post('/entrada', (req, res) => {
    console.log('Entrou na rota de entrada de estoque');
    
    var id_prod = req.body.id;
    var qtd_entrada = req.body.qtd;

    // Validacao de novo
    if (id_prod == null) {
        console.log('Sem ID');
        res.status(400).send("Falta ID");
        return;
    }

    // Update direto
    // Tive que fazer uma query pra somar
    var sql_update = "UPDATE produtos SET qtd_estoque = qtd_estoque + ? WHERE id = ?";
    
    db.run(sql_update, [qtd_entrada, id_prod], function(err) {
        if (err) {
            console.log(err);
            res.status(400).json({"error": res.message});
            return;
        }
        // Registrar movimentação
        const sql_mov = "INSERT INTO movimentacoes (id_produto, tipo, quantidade, data) VALUES (?, ?, ?, ?)";
        const dataMov = new Date().toISOString();
        db.run(sql_mov, [id_prod, 'entrada', qtd_entrada, dataMov], function(err2) {
            if (err2) {
                console.log('Erro ao registrar movimentação:', err2);
            }
            // Não bloqueia resposta ao usuário
        });
        console.log('Atualizou estoque, linhas afetadas: ' + this.changes);
        res.json({ message: "Atualizado", changes: this.changes });
    });
});

// ROTA: Remover Estoque (Saída)
app.post('/saida', (req, res) => {
    console.log('Entrou na rota de saida de estoque');
    
    var id_prod = req.body.id;
    var qtd_saida = req.body.qtd;

    // Validacao de novo (copiei de cima)
    if (id_prod == null) {
        console.log('Sem ID');
        res.status(400).send("Falta ID");
        return;
    }

    // Update pra diminuir
    var sql_update = "UPDATE produtos SET qtd_estoque = qtd_estoque - ? WHERE id = ?";
    
    db.run(sql_update, [qtd_saida, id_prod], function(err) {
        if (err) {
            console.log(err);
            res.status(400).json({"error": res.message});
            return;
        }
        // Registrar movimentação
        const sql_mov = "INSERT INTO movimentacoes (id_produto, tipo, quantidade, data) VALUES (?, ?, ?, ?)";
        const dataMov = new Date().toISOString();
        db.run(sql_mov, [id_prod, 'saida', qtd_saida, dataMov], function(err2) {
            if (err2) {
                console.log('Erro ao registrar movimentação:', err2);
            }
            // Não bloqueia resposta ao usuário
        });
        console.log('Saiu do estoque, linhas afetadas: ' + this.changes);
        res.json({ message: "Atualizado", changes: this.changes });
    });
});

// ROTA: Deletar produto (Extra que fiz pra testar)
app.delete('/deletar/:id', (req, res) => {
    console.log('Vou deletar o id: ' + req.params.id);
    db.run("DELETE FROM produtos WHERE id = ?", req.params.id, function(err) {
        if (err) {
            res.status(400).json({"error": res.message});
            return;
        }
        res.json({"message": "deletado", changes: this.changes});
    });
});

// --- ROTA NOVA: RELATORIO DE BAIXO ESTOQUE ---
app.get('/relatorio/baixo-estoque', (req, res) => {
    console.log('Gerando relatorio de baixo estoque...');
    // Pega tudo que tem menos de 5 unidades (regra da minha cabeca)
    let sql = "SELECT * FROM produtos WHERE qtd_estoque < 5";
    
    db.all(sql, [], (err, rows) => {
        if (err) {
            res.status(400).json({ "error": err.message });
            return;
        }
        res.json({ "data": rows });
    });
});

// --- ROTA NOVA: TOTAL EM DINHEIRO ---
app.get('/relatorio/total-valor', (req, res) => {
    console.log('Calculando valor total do estoque...');
    // Fazendo a conta direto no banco SQL
    let sql = "SELECT SUM(qtd_estoque * valor_unitario) as total FROM produtos";
    
    db.get(sql, [], (err, row) => {
        if (err) {
            res.status(400).json({ "error": err.message });
            return;
        }
        // Se nao tiver nada retorna 0
        let total = row.total || 0;
        console.log('Total calculado: ' + total);
        res.json({ "total": total });
    });
});

// ROTA: Histórico de movimentações de um produto
app.get('/historico/:id_produto', (req, res) => {
    const id_produto = req.params.id_produto;
    const sql = `SELECT tipo, quantidade, data FROM movimentacoes WHERE id_produto = ? ORDER BY data DESC`;
    db.all(sql, [id_produto], (err, rows) => {
        if (err) {
            res.status(400).json({ "error": err.message });
            return;
        }
        res.json({ data: rows });
    });
});

// Ligar o servidor
app.listen(port, () => {
    console.log(`Servidor rodando na porta ${port}. Vai lá no navegador.`);
});