import { SoAdministrador } from "@/components/so-administrador";
import { Cabecalho } from "@/components/ui";
import { redirect } from "next/navigation";

import { ehPlanoFornecedor } from "@/lib/planos";
import { escopoAtual } from "@/lib/sessao";

import { criarFornecedor } from "../acoes";
import { FormularioFornecedor } from "../formulario";
import { VALORES_VAZIOS } from "../valores";
import { Factory } from "lucide-react";
import { Pagina } from "@/components/pagina";

export default async function PaginaNovoFornecedor() {
  const { ehAdmin, plano } = await escopoAtual();

  // No plano Fornecedor a indústria é uma só, a própria empresa.
  if (ehPlanoFornecedor(plano)) redirect("/fornecedores");

  // Cadastro é do administrador; o preposto que chega por link fica sabendo.
  if (!ehAdmin) {
    return (
      <SoAdministrador
        oQue="Cadastrar indústria é com o administrador do escritório."
        voltar={{ href: "/fornecedores", rotulo: "Ver as indústrias" }}
      />
    );
  }

  return (
    <Pagina>
      <Cabecalho
        voltar={{ href: "/fornecedores", rotulo: "Fornecedores" }}
        icone={Factory}
        titulo="Nova indústria"
        descricao="Depois de salvar você poderá subir o logo dela e cadastrar os aditivos."
      />
      <FormularioFornecedor
        acao={criarFornecedor}
        valores={VALORES_VAZIOS}
        rotuloEnvio="Cadastrar indústria"
      />
    </Pagina>
  );
}
