import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import {
  ChangeStatusDto,
  ConvertAccountDto,
  CreateAccountDto,
  CreateContactDto,
  ListAccountsQuery,
  UpdateAccountDto,
  UpdateContactDto,
} from './accounts.dto';
import { AccountsService } from './accounts.service';

@Controller('accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  list(@Query() q: ListAccountsQuery) {
    return this.accounts.list(q);
  }

  // Antes de ':id' para que no lo capture.
  @Get('pipeline')
  pipeline() {
    return this.accounts.pipeline();
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.findOne(id);
  }

  @Post()
  create(@Body() dto: CreateAccountDto, @CurrentUser() user?: AuthUser) {
    return this.accounts.create(dto, user?.member_id);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAccountDto, @CurrentUser() user?: AuthUser) {
    return this.accounts.update(id, dto, user?.member_id);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.remove(id);
  }

  @Post(':id/status')
  changeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeStatusDto,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.accounts.changeStatus(id, dto, user?.id);
  }

  @Post(':id/verify')
  verify(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user?: AuthUser) {
    return this.accounts.verify(id, user?.member_id);
  }

  @Post(':id/convert')
  convert(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConvertAccountDto, @CurrentUser() user?: AuthUser) {
    return this.accounts.convert(id, dto, user?.id);
  }

  @Post(':id/contacts')
  addContact(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateContactDto) {
    return this.accounts.addContact(id, dto);
  }
}

@Controller('contacts')
export class ContactsController {
  constructor(private readonly accounts: AccountsService) {}

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateContactDto) {
    return this.accounts.updateContact(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.removeContact(id);
  }
}
