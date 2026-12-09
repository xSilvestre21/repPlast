/**
 * O PDF da nota do modo simulado (`lib/nuvem-fiscal-simulado.ts`): uma folha
 * que se parece com a de uma NFS-e o bastante para conferir o caminho — abrir,
 * baixar, anexar ao e-mail — e que grita, em vermelho, que não vale nada.
 */

import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

export interface DadosNfseSimulada {
  numero: string;
  codigoVerificacao: string;
  emitidaEm: Date;
  cancelada: boolean;
  prestador: string;
  tomador: string;
  tomadorDocumento: string;
  descricao: string;
  valor: number;
  competencia: string;
}

const MOEDA = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const DATA = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

const estilos = StyleSheet.create({
  pagina: { padding: 40, fontSize: 10, fontFamily: "Helvetica", color: "#222" },
  aviso: {
    borderWidth: 2,
    borderColor: "#b42318",
    color: "#b42318",
    padding: 10,
    marginBottom: 18,
    fontFamily: "Helvetica-Bold",
    fontSize: 11,
    textAlign: "center",
  },
  titulo: { fontSize: 16, fontFamily: "Helvetica-Bold", marginBottom: 4 },
  linha: { flexDirection: "row", marginTop: 3 },
  rotulo: { width: 130, color: "#666" },
  bloco: { marginTop: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#ddd" },
  subtitulo: { fontFamily: "Helvetica-Bold", marginBottom: 4 },
  valor: { fontSize: 14, fontFamily: "Helvetica-Bold", marginTop: 4 },
});

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <View style={estilos.linha}>
      <Text style={estilos.rotulo}>{rotulo}</Text>
      <Text>{valor}</Text>
    </View>
  );
}

function DocumentoNfseSimulada({ dados }: { dados: DadosNfseSimulada }) {
  return (
    <Document title={`NFS-e simulada ${dados.numero}`}>
      <Page size="A4" style={estilos.pagina}>
        <Text style={estilos.aviso}>
          NOTA SIMULADA — SEM VALOR FISCAL. Gerada no modo de teste do RepPlast; não foi à prefeitura.
          {dados.cancelada ? "\nCANCELADA." : ""}
        </Text>

        <Text style={estilos.titulo}>Nota Fiscal de Serviço eletrônica nº {dados.numero}</Text>
        <Linha rotulo="Código de verificação" valor={dados.codigoVerificacao} />
        <Linha rotulo="Emitida em" valor={DATA.format(dados.emitidaEm)} />
        <Linha rotulo="Competência" valor={dados.competencia} />

        <View style={estilos.bloco}>
          <Text style={estilos.subtitulo}>Prestador</Text>
          <Text>{dados.prestador}</Text>
        </View>

        <View style={estilos.bloco}>
          <Text style={estilos.subtitulo}>Tomador</Text>
          <Text>{dados.tomador}</Text>
          <Text>{dados.tomadorDocumento}</Text>
        </View>

        <View style={estilos.bloco}>
          <Text style={estilos.subtitulo}>Serviço</Text>
          <Text>{dados.descricao}</Text>
          <Text style={estilos.valor}>{MOEDA.format(dados.valor)}</Text>
        </View>
      </Page>
    </Document>
  );
}

export async function gerarNfseSimulada(dados: DadosNfseSimulada): Promise<Buffer> {
  return renderToBuffer(<DocumentoNfseSimulada dados={dados} />);
}
