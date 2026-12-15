import { Module } from '@nestjs/common';
import { PedidosModule } from '../pedidos/pedidos.module.js';
import { ChatJugadorController, ChatStaffController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { EventosChat } from './eventos-chat.js';

/** Chat entre los jugadores y la agencia. */
@Module({
  imports: [PedidosModule],
  controllers: [ChatJugadorController, ChatStaffController],
  providers: [ChatService, EventosChat],
  exports: [ChatService, EventosChat],
})
export class ChatModule {}
